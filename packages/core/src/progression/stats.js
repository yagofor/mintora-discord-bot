import { userStats } from '@mintora/db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { trackStat } from './tracking.js';

/**
 * Lifetime counters per user (shifts worked, coins earned, games won…).
 * Achievements, quests and the profile read from these.
 */
export async function incStat(executor, userId, stat, delta = 1) {
  const amount = Math.round(delta);
  if (!amount) return;
  const db = executor ?? getDb();
  const [row] = await db
    .insert(userStats)
    .values({ userId: String(userId), stat, value: amount })
    .onConflictDoUpdate({
      target: [userStats.userId, userStats.stat],
      set: { value: sql`${userStats.value} + excluded.value` },
    })
    .returning({ value: userStats.value });
  await trackStat(db, userId, stat, Number(row.value), amount);
}

/** Keeps the maximum of the stored and the given value. */
export async function maxStat(executor, userId, stat, value) {
  const db = executor ?? getDb();
  const [row] = await db
    .insert(userStats)
    .values({ userId: String(userId), stat, value: Math.round(value) })
    .onConflictDoUpdate({
      target: [userStats.userId, userStats.stat],
      set: { value: sql`GREATEST(${userStats.value}, excluded.value)` },
    })
    .returning({ value: userStats.value });
  await trackStat(db, userId, stat, Number(row.value));
}

export async function setStat(executor, userId, stat, value) {
  const db = executor ?? getDb();
  await db
    .insert(userStats)
    .values({ userId: String(userId), stat, value: Math.round(value) })
    .onConflictDoUpdate({ target: [userStats.userId, userStats.stat], set: { value: Math.round(value) } });
  await trackStat(db, userId, stat, Math.round(value));
}

export async function getStats(executor, userId, stats) {
  const db = executor ?? getDb();
  const where = stats?.length
    ? and(eq(userStats.userId, String(userId)), inArray(userStats.stat, stats))
    : eq(userStats.userId, String(userId));
  const rows = await db.select().from(userStats).where(where);
  return Object.fromEntries(rows.map((row) => [row.stat, row.value]));
}

export async function getStat(executor, userId, stat) {
  return (await getStats(executor, userId, [stat]))[stat] ?? 0;
}
