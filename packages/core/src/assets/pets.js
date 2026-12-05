import { userPets, users } from '@mintora/db';
import { and, asc, eq, sql } from 'drizzle-orm';
import {
  HAPPINESS_PER_HOUR,
  HUNGER_PER_HOUR,
  HUNGRY_BELOW,
  MAX_PET_LEVEL,
  MAX_PETS,
  PET_MAP,
  PETS,
  PLAY_COOLDOWN_HOURS,
  perkValue,
  petXpToNext,
} from '../content/pets.js';
import { getDb } from '../db.js';
import { AppError, ValidationError } from '../errors.js';
import { incStat } from '../progression/stats.js';
import { lockUser } from '../users/index.js';
import { random } from '../util/random.js';

/**
 * Pets: hatched from eggs, fed with pet food, levelled by treats and play.
 * The active pet's bonus is cached on `users.flags.pet` (with the moment it
 * gets too hungry), so hot paths like `addXp` never query the pets table.
 */
const HOUR = 3_600_000;

/** Current hunger / happiness (they decay since the last feeding). */
export function petState(pet, now = new Date()) {
  const hours = Math.max(0, (now - new Date(pet.lastFedAt)) / HOUR);
  const hunger = Math.max(0, Math.round(pet.hunger - hours * HUNGER_PER_HOUR));
  const happiness = Math.max(0, Math.round(pet.happiness - hours * HAPPINESS_PER_HOUR));
  const definition = PET_MAP.get(pet.petKey);
  return {
    hunger,
    happiness,
    hungry: hunger < HUNGRY_BELOW,
    perk: definition?.perk ?? null,
    value: definition ? perkValue(definition, pet.level) : 0,
    xpNeeded: petXpToNext(pet.level),
  };
}

/** Moment the pet drops below the hunger threshold. */
const hungryAt = (pet) =>
  new Date(
    new Date(pet.lastFedAt).getTime() + Math.max(0, (pet.hunger - HUNGRY_BELOW) / HUNGER_PER_HOUR) * HOUR,
  );

/** Bonus of the active pet for `kind` ('xp' | 'work' | 'luck'), from the cached flag. */
export function petBonus(user, kind, now = new Date()) {
  const pet = user?.flags?.pet;
  if (!pet || pet.perk !== kind) return 0;
  return new Date(pet.activeUntil) > now ? Number(pet.value) || 0 : 0;
}

async function syncActiveFlag(tx, userId) {
  const [active] = await tx
    .select()
    .from(userPets)
    .where(and(eq(userPets.userId, String(userId)), eq(userPets.active, true)));
  const definition = active ? PET_MAP.get(active.petKey) : null;
  const flag =
    active && definition
      ? {
          id: active.id,
          key: active.petKey,
          perk: definition.perk,
          value: perkValue(definition, active.level),
          activeUntil: hungryAt(active).toISOString(),
        }
      : null;
  await tx
    .update(users)
    .set({ flags: sql`${users.flags} || ${JSON.stringify({ pet: flag })}::jsonb` })
    .where(eq(users.id, String(userId)));
  return flag;
}

export async function listPets(executor, userId) {
  const db = executor ?? getDb();
  return db
    .select()
    .from(userPets)
    .where(eq(userPets.userId, String(userId)))
    .orderBy(asc(userPets.id));
}

function addPetXp(pet, amount) {
  let { level, xp } = pet;
  xp += amount;
  while (level < MAX_PET_LEVEL && xp >= petXpToNext(level)) {
    xp -= petXpToNext(level);
    level++;
  }
  if (level >= MAX_PET_LEVEL) xp = Math.min(xp, petXpToNext(MAX_PET_LEVEL));
  return { level, xp, levelled: level > pet.level };
}

/** Use handler for eggs. */
async function hatch({ tx, user, item }) {
  const owned = await listPets(tx, user.id);
  if (owned.length >= MAX_PETS) throw new AppError('assets:pets.errors.slots', { max: MAX_PETS });
  const pool = PETS.filter((pet) => pet.egg === (item.data?.egg ?? 'common'));
  const total = pool.reduce((sum, pet) => sum + pet.weight, 0);
  let roll = random() * total;
  const species = pool.find((pet) => (roll -= pet.weight) < 0) ?? pool.at(-1);
  const [pet] = await tx
    .insert(userPets)
    .values({
      userId: user.id,
      petKey: species.key,
      name: species.key,
      active: owned.every((entry) => !entry.active),
    })
    .returning();
  if (pet.active) await syncActiveFlag(tx, user.id);
  await incStat(tx, user.id, 'pets_hatched', 1);
  return {
    kind: 'pet',
    pet: pet.petKey,
    petId: pet.id,
    message: 'assets:pets.hatched',
    vars: { pet: pet.petKey },
    consumed: 1,
  };
}

/** Use handler for pet food: feeds the active pet. */
async function feed({ tx, user, item, qty }) {
  const [pet] = await tx
    .select()
    .from(userPets)
    .where(and(eq(userPets.userId, user.id), eq(userPets.active, true)))
    .for('update');
  if (!pet) throw new AppError('assets:pets.errors.no_active');
  const state = petState(pet);
  const hunger = Math.min(100, state.hunger + (item.data?.hunger ?? 0) * qty);
  const happiness = Math.min(100, state.happiness + (item.data?.happiness ?? 0) * qty);
  const grown = addPetXp(pet, (item.data?.petXp ?? 5) * qty);
  await tx
    .update(userPets)
    .set({ hunger, happiness, level: grown.level, xp: grown.xp, lastFedAt: new Date() })
    .where(eq(userPets.id, pet.id));
  await syncActiveFlag(tx, user.id);
  await incStat(tx, user.id, 'pet_meals', qty);
  return {
    kind: 'pet_fed',
    message: grown.levelled ? 'assets:pets.fed_level' : 'assets:pets.fed',
    vars: { level: grown.level, hunger },
    consumed: qty,
  };
}

export function installPetHandlers(register) {
  register('pet_egg', hatch);
  register('pet_food', feed);
}

export async function setActivePet({ userId, petId, db = getDb() }) {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const [pet] = await tx
      .select()
      .from(userPets)
      .where(and(eq(userPets.id, Number(petId)), eq(userPets.userId, String(userId))));
    if (!pet) throw new AppError('assets:pets.errors.not_found');
    await tx
      .update(userPets)
      .set({ active: false })
      .where(eq(userPets.userId, String(userId)));
    await tx.update(userPets).set({ active: true }).where(eq(userPets.id, pet.id));
    return syncActiveFlag(tx, userId);
  });
}

export async function renamePet({ userId, petId, name, db = getDb() }) {
  const clean = String(name ?? '')
    .replace(/[\n\r@<>#*_`~|]/g, '')
    .trim()
    .slice(0, 24);
  if (clean.length < 2) throw new ValidationError('assets:pets.errors.name');
  const [row] = await db
    .update(userPets)
    .set({ name: clean })
    .where(and(eq(userPets.id, Number(petId)), eq(userPets.userId, String(userId))))
    .returning();
  if (!row) throw new AppError('assets:pets.errors.not_found');
  return row;
}

/** Playing makes the pet happy and gives some pet XP (every few hours). */
export async function playWithPet({ userId, db = getDb(), now = new Date() }) {
  return db.transaction(async (tx) => {
    const user = await lockUser(tx, userId);
    const [pet] = await tx
      .select()
      .from(userPets)
      .where(and(eq(userPets.userId, user.id), eq(userPets.active, true)))
      .for('update');
    if (!pet) throw new AppError('assets:pets.errors.no_active');
    const last = user.flags?.petPlayedAt ? new Date(user.flags.petPlayedAt) : null;
    if (last && now - last < PLAY_COOLDOWN_HOURS * HOUR) {
      throw new AppError('assets:pets.errors.tired', {
        when: new Date(last.getTime() + PLAY_COOLDOWN_HOURS * HOUR),
      });
    }
    const state = petState(pet, now);
    const grown = addPetXp(pet, 30 + Math.round(state.happiness / 5));
    // playing does not feed: keep the current hunger, reset the decay anchor accordingly
    await tx
      .update(userPets)
      .set({
        happiness: Math.min(100, state.happiness + 25),
        hunger: state.hunger,
        lastFedAt: now,
        level: grown.level,
        xp: grown.xp,
      })
      .where(eq(userPets.id, pet.id));
    await tx
      .update(users)
      .set({ flags: sql`${users.flags} || ${JSON.stringify({ petPlayedAt: now.toISOString() })}::jsonb` })
      .where(eq(users.id, user.id));
    await syncActiveFlag(tx, user.id);
    return { level: grown.level, levelled: grown.levelled };
  });
}
