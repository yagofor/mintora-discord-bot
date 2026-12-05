import { users } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { installBusinessHandlers } from '../assets/businesses.js';
import { installPetHandlers } from '../assets/pets.js';
import { getDb } from '../db.js';
import { AppError, ValidationError } from '../errors.js';
import { claimOperation } from '../ledger/index.js';
import { addXp } from '../progression/levels.js';
import { incStat } from '../progression/stats.js';
import { addEnergy, lockUser } from '../users/index.js';
import { installCosmeticHandlers } from './cosmetics.js';
import { installCrateHandlers } from './crates.js';
import { countItem, getItem, removeItem } from './index.js';

/**
 * Item usage. Categories can register extra handlers (crates, pet eggs,
 * cosmetics…) from their own modules.
 */
const handlers = new Map();

/** @param {(ctx: { tx: any, user: any, item: any, qty: number }) => Promise<object>} handler */
export function registerUseHandler(match, handler) {
  handlers.set(match, handler);
}

function findHandler(item) {
  return handlers.get(item.key) ?? handlers.get(item.category) ?? null;
}

async function setBoost(tx, user, kind, multiplier, minutes, qty) {
  const current = user.flags?.boosts?.[kind];
  const base =
    current && new Date(current.until) > new Date() ? new Date(current.until).getTime() : Date.now();
  const until = new Date(base + minutes * qty * 60_000).toISOString();
  await tx
    .update(users)
    .set({
      flags: sql`jsonb_set(${users.flags}, '{boosts}', COALESCE(${users.flags}->'boosts', '{}'::jsonb) || ${JSON.stringify({ [kind]: { multiplier, until } })}::jsonb)`,
    })
    .where(eq(users.id, user.id));
  return until;
}

registerUseHandler('food', async ({ tx, user, item, qty }) => {
  const result = await addEnergy(tx, user.id, item.data.energy * qty, {
    overflow: Boolean(item.data.overflow),
  });
  if (item.data.xpBoost) await setBoost(tx, user, 'xp', 1 + item.data.xpBoost, 30, qty);
  await incStat(tx, user.id, 'food_eaten', qty);
  return { kind: 'energy', gained: result.gained, energy: result.after };
});

registerUseHandler('energy_potion', async ({ tx, user, item, qty }) => {
  const result = await addEnergy(tx, user.id, item.data.energy * qty, { overflow: true });
  return { kind: 'energy', gained: result.gained, energy: result.after };
});

for (const key of ['xp_boost', 'work_boost', 'luck_potion']) {
  registerUseHandler(key, async ({ tx, user, item, qty }) => {
    const until = await setBoost(tx, user, item.data.effect, item.data.multiplier, item.data.minutes, qty);
    return { kind: 'boost', effect: item.data.effect, multiplier: item.data.multiplier, until };
  });
}

registerUseHandler('streak_freeze', async ({ tx, user, qty }) => {
  await tx
    .update(users)
    .set({ streakFreezes: user.streakFreezes + qty })
    .where(eq(users.id, user.id));
  return { kind: 'freeze', total: user.streakFreezes + qty };
});

registerUseHandler('lawyer_card', async ({ tx, user }) => {
  if (!user.jailedUntil || user.jailedUntil <= new Date()) throw new AppError('work:use.not_jailed');
  await tx.update(users).set({ jailedUntil: null }).where(eq(users.id, user.id));
  return { kind: 'released', consumed: 1 };
});

registerUseHandler('bodyguard', async ({ tx, user, item, qty }) => {
  const current = user.flags?.protectedUntil ? new Date(user.flags.protectedUntil).getTime() : 0;
  const until = new Date(
    Math.max(Date.now(), current) + item.data.protectionHours * qty * 3_600_000,
  ).toISOString();
  await tx
    .update(users)
    .set({ flags: sql`${users.flags} || ${JSON.stringify({ protectedUntil: until })}::jsonb` })
    .where(eq(users.id, user.id));
  return { kind: 'protected', until };
});

registerUseHandler('energy_core', async ({ tx, user, item, qty }) => {
  const used = Number(user.flags?.energyCores ?? 0);
  const allowed = Math.max(0, (item.data.maxStack ?? 5) - used);
  const apply = Math.min(allowed, qty);
  if (apply <= 0) throw new AppError('errors:limit_reached');
  await tx
    .update(users)
    .set({
      energyMax: user.energyMax + item.data.energyMax * apply,
      flags: sql`${users.flags} || ${JSON.stringify({ energyCores: used + apply })}::jsonb`,
    })
    .where(eq(users.id, user.id));
  return { kind: 'energy_max', energyMax: user.energyMax + item.data.energyMax * apply, consumed: apply };
});

installCrateHandlers(registerUseHandler);
installCosmeticHandlers(registerUseHandler);
installPetHandlers(registerUseHandler);
installBusinessHandlers(registerUseHandler);

/** Items that do something when used. */
export function isUsable(item) {
  return Boolean(item && findHandler(item));
}

/**
 * Uses (consumes) `qty` of an item.
 * @returns {Promise<{ item: any, qty: number, effect: object }>}
 */
export async function useItem({ userId, itemKey, qty = 1, operationId }) {
  const item = getItem(itemKey);
  if (!item) throw new AppError('errors:unknown_item');
  if (!Number.isInteger(qty) || qty < 1 || qty > 100) throw new ValidationError('errors:invalid_amount');
  const handler = findHandler(item);
  if (!handler) throw new AppError('work:use.not_usable');
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'use', userId);
    const user = await lockUser(tx, userId);
    const have = await countItem(tx, user.id, itemKey);
    if (have < qty) throw new AppError('errors:not_enough_items', { have, item: itemKey });
    const effect = await handler({ tx, user, item, qty });
    const consumed = effect.consumed ?? qty;
    if (consumed > 0 && effect.keep !== true) await removeItem(tx, user.id, itemKey, consumed);
    await incStat(tx, user.id, 'items_used', consumed);
    if (effect.xp) effect.xpResult = await addXp(tx, user.id, effect.xp, { source: 'use' });
    return { item, qty: consumed, effect };
  });
}
