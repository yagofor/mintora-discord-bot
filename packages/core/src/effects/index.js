import { globalEffects } from '@mintora/db';
import { and, desc, eq, gt, lte } from 'drizzle-orm';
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

/**
 * Multiplier of the strongest active effect of a kind (1 when none).
 * Effects of the same kind never stack: five finished contracts that each
 * grant "double XP ×1.5" used to multiply into ×7.6 XP for everyone.
 */
export function effectMultiplier(kind) {
  return activeEffects()
    .filter((effect) => effect.kind === kind)
    .reduce((best, effect) => Math.max(best, effect.multiplier), 1);
}

export async function startEffect(
  { kind, multiplier, durationMs, source = 'admin', meta = {}, extend = false },
  db = getDb(),
) {
  const now = new Date();
  if (extend) {
    // contract buffs: an identical effect that is still running is extended
    // instead of adding a second copy of it
    const [running] = await db
      .select()
      .from(globalEffects)
      .where(
        and(
          eq(globalEffects.kind, kind),
          eq(globalEffects.multiplier, multiplier),
          lte(globalEffects.startsAt, now),
          gt(globalEffects.endsAt, now),
        ),
      )
      .orderBy(desc(globalEffects.endsAt))
      .limit(1);
    if (running) {
      const endsAt = new Date(Math.max(running.endsAt.getTime(), now.getTime() + durationMs));
      const [row] = await db
        .update(globalEffects)
        .set({ endsAt })
        .where(eq(globalEffects.id, running.id))
        .returning();
      await refreshEffects(db);
      return row;
    }
  }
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
