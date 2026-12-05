import { globalEffects } from '@mintora/db';
import { and, gt, lte } from 'drizzle-orm';
import { getDb } from '../db.js';

/**
 * Global time-boxed effects: double XP weekends, casino happy hour, gold rush,
 * contract bonuses… Cached briefly because they are read on every action.
 */
export const EFFECTS = Object.freeze({
  DOUBLE_XP: 'double_xp',
  WORK_BONUS: 'work_bonus',
  HAPPY_HOUR: 'happy_hour',
  GOLD_RUSH: 'gold_rush',
  MARKET_BOOM: 'market_boom',
  LUCKY_HOUR: 'lucky_hour',
});

let cache = { at: 0, list: [] };

export async function refreshEffects(db = getDb()) {
  const now = new Date();
  const list = await db
    .select()
    .from(globalEffects)
    .where(and(lte(globalEffects.startsAt, now), gt(globalEffects.endsAt, now)));
  cache = { at: Date.now(), list };
  return list;
}

/** Active effects (sync, from cache; refreshed every 30s in the background). */
export function activeEffects() {
  if (Date.now() - cache.at > 30_000) refreshEffects().catch(() => {});
  const now = Date.now();
  return cache.list.filter((effect) => effect.startsAt.getTime() <= now && effect.endsAt.getTime() > now);
}

/** Combined multiplier of all active effects of a kind (1 when none). */
export function effectMultiplier(kind) {
  return activeEffects()
    .filter((effect) => effect.kind === kind)
    .reduce((product, effect) => product * effect.multiplier, 1);
}

export async function startEffect(
  { kind, multiplier, durationMs, source = 'admin', meta = {} },
  db = getDb(),
) {
  const now = new Date();
  const [row] = await db
    .insert(globalEffects)
    .values({ kind, multiplier, startsAt: now, endsAt: new Date(now.getTime() + durationMs), source, meta })
    .returning();
  await refreshEffects(db);
  return row;
}

export function __setEffectsForTests(list) {
  cache = { at: Date.now(), list };
}
