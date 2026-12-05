import { users } from '@mintora/db';
import { eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import { customAlphabet } from 'nanoid';
import { getDb, withTx } from '../db.js';
import { AppError, NotFoundError } from '../errors.js';
import { ensureUserAccounts } from '../ledger/accounts.js';
import { setting } from '../settings/index.js';
import { MINUTE, snowflakeDate } from '../util/time.js';

const referralCode = customAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 8);

/**
 * Upserts a Discord user and returns the row. Light-weight: profile fields are
 * only rewritten when they changed or every couple of minutes (activity).
 * @param {{ id: string, username?: string, globalName?: string|null, avatar?: string|null }} discordUser
 * @param {{ locale?: string, tx?: any }} [options]
 */
export async function ensureUser(discordUser, { locale, tx } = {}) {
  const db = tx ?? getDb();
  const values = {
    id: String(discordUser.id),
    username: discordUser.username ?? '',
    displayName: discordUser.globalName ?? discordUser.displayName ?? null,
    avatar: discordUser.avatar ?? null,
    detectedLocale: locale ?? null,
    discordCreatedAt: snowflakeDate(discordUser.id),
    referralCode: referralCode(),
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const [row] = await db
        .insert(users)
        .values(values)
        .onConflictDoUpdate({
          target: users.id,
          set: {
            username: sql`excluded.username`,
            displayName: sql`excluded.display_name`,
            avatar: sql`excluded.avatar`,
            detectedLocale: sql`COALESCE(excluded.detected_locale, ${users.detectedLocale})`,
            lastActiveAt: sql`now()`,
          },
          setWhere: sql`${users.lastActiveAt} < now() - interval '2 minutes'
            OR ${users.username} IS DISTINCT FROM excluded.username
            OR ${users.avatar} IS DISTINCT FROM excluded.avatar
            OR ${users.displayName} IS DISTINCT FROM excluded.display_name
            OR ${users.detectedLocale} IS DISTINCT FROM COALESCE(excluded.detected_locale, ${users.detectedLocale})`,
        })
        .returning({ ...getTableColumns(users), inserted: sql`(xmax = 0)` });
      if (row) {
        const { inserted, ...user } = row;
        if (inserted) await ensureUserAccounts(db, user.id);
        return Object.assign(user, { isNew: Boolean(inserted) });
      }
      const existing = await getUser(values.id, db);
      if (existing) return Object.assign(existing, { isNew: false });
    } catch (error) {
      // Extremely rare referral code collision → retry with a new code.
      if (String(error?.cause?.constraint ?? error?.constraint ?? '').includes('referral_code')) {
        values.referralCode = referralCode();
        continue;
      }
      throw error;
    }
  }
  throw new Error('ensureUser failed');
}

/** Ensures a user row exists for an id only (e.g. a mentioned target that never used the bot). */
export async function ensureUserById(id, tx) {
  const db = tx ?? getDb();
  const existing = await getUser(id, db);
  if (existing) return existing;
  return ensureUser({ id }, { tx: db });
}

export async function getUser(id, executor) {
  const db = executor ?? getDb();
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.id, String(id)))
    .limit(1);
  return row ?? null;
}

export async function requireUser(id, executor) {
  const user = await getUser(id, executor);
  if (!user) throw new NotFoundError('errors.user_not_found');
  return user;
}

export async function getUsers(ids, executor) {
  if (!ids.length) return [];
  const db = executor ?? getDb();
  return db
    .select()
    .from(users)
    .where(inArray(users.id, ids.map(String)));
}

/** Locks the user row for the rest of the transaction. */
export async function lockUser(tx, id) {
  const [row] = await tx
    .select()
    .from(users)
    .where(eq(users.id, String(id)))
    .for('update');
  if (!row) throw new NotFoundError('errors.user_not_found');
  return row;
}

export async function updateUser(executor, id, patch) {
  const db = executor ?? getDb();
  const [row] = await db
    .update(users)
    .set(patch)
    .where(eq(users.id, String(id)))
    .returning();
  return row;
}

/** Merges keys into a JSONB column (settings / profile / flags / equipment). */
export async function mergeUserJson(executor, id, column, patch) {
  const db = executor ?? getDb();
  const col = users[column];
  const [row] = await db
    .update(users)
    .set({ [column]: sql`${col} || ${JSON.stringify(patch)}::jsonb` })
    .where(eq(users.id, String(id)))
    .returning();
  return row;
}

/* ───────────────────────────── Energy ───────────────────────────── */

/** Lazily regenerated energy. Pure — works on a user row. */
export function energyOf(user, now = new Date()) {
  const regenMs = setting('energy').regenMinutes * MINUTE;
  const max = user.energyMax;
  if (user.energy >= max) return { energy: user.energy, max, nextAt: null, fullAt: null };
  const elapsed = Math.max(0, now - user.energyUpdatedAt);
  const gained = Math.floor(elapsed / regenMs);
  const energy = Math.min(max, user.energy + gained);
  if (energy >= max) return { energy, max, nextAt: null, fullAt: null };
  const nextAt = new Date(user.energyUpdatedAt.getTime() + (gained + 1) * regenMs);
  const fullAt = new Date(user.energyUpdatedAt.getTime() + (max - user.energy) * regenMs);
  return { energy, max, nextAt, fullAt };
}

/** Spends energy atomically, keeping partial regeneration progress. */
export async function spendEnergy(tx, userId, amount, now = new Date()) {
  return withTx(tx, async (trx) => {
    const user = await lockUser(trx, userId);
    const state = energyOf(user, now);
    if (state.energy < amount) {
      throw new AppError('errors.not_enough_energy', {
        energy: state.energy,
        needed: amount,
        nextAt: state.nextAt,
      });
    }
    const regenMs = setting('energy').regenMinutes * MINUTE;
    let anchor = now;
    if (user.energy < user.energyMax) {
      const gained = Math.floor(Math.max(0, now - user.energyUpdatedAt) / regenMs);
      if (user.energy + gained < user.energyMax)
        anchor = new Date(user.energyUpdatedAt.getTime() + gained * regenMs);
    }
    const [row] = await trx
      .update(users)
      .set({ energy: state.energy - amount, energyUpdatedAt: anchor })
      .where(eq(users.id, user.id))
      .returning();
    return { user: row, before: state.energy, after: state.energy - amount };
  });
}

/** Restores energy (food, potions). Can overflow the max when `overflow` is true. */
export async function addEnergy(tx, userId, amount, { overflow = false, now = new Date() } = {}) {
  return withTx(tx, async (trx) => {
    const user = await lockUser(trx, userId);
    const state = energyOf(user, now);
    const cap = overflow ? Math.max(user.energyMax * 2, state.energy) : user.energyMax;
    const next = Math.min(cap, state.energy + amount);
    const [row] = await trx
      .update(users)
      .set({ energy: next, energyUpdatedAt: now })
      .where(eq(users.id, user.id))
      .returning();
    return { user: row, before: state.energy, after: next, gained: next - state.energy };
  });
}

/* ───────────────────────────── Status helpers ───────────────────────────── */

export const isJailed = (user, now = new Date()) => Boolean(user.jailedUntil && user.jailedUntil > now);
export const isBankrupt = (user, now = new Date()) => Boolean(user.bankruptUntil && user.bankruptUntil > now);

/** Days since the Discord account was created. */
export function accountAgeDays(user, now = new Date()) {
  const created = user.discordCreatedAt ?? snowflakeDate(user.id);
  return created ? (now - created) / 86_400_000 : 0;
}

/** Days since the user started using the bot. */
export const botAgeDays = (user, now = new Date()) => (now - user.createdAt) / 86_400_000;

/** Effective UI language for a user. */
export function userLocale(user, guildLocale, fallback = 'en') {
  return user?.locale || guildLocale || user?.detectedLocale || fallback;
}
