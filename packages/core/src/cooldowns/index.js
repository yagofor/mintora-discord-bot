import { cooldowns } from '@mintora/db';
import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { CooldownError } from '../errors.js';

/** Returns the expiry date when the cooldown is active, otherwise null. */
export async function getCooldown(executor, userId, key) {
  const db = executor ?? getDb();
  const [row] = await db
    .select({ expiresAt: cooldowns.expiresAt })
    .from(cooldowns)
    .where(and(eq(cooldowns.userId, String(userId)), eq(cooldowns.key, key)));
  return row && row.expiresAt > new Date() ? row.expiresAt : null;
}

/** Map of key → expiry for active cooldowns among `keys`. */
export async function getCooldowns(executor, userId, keys) {
  const db = executor ?? getDb();
  const list = await db
    .select()
    .from(cooldowns)
    .where(and(eq(cooldowns.userId, String(userId)), inArray(cooldowns.key, keys)));
  const now = new Date();
  return Object.fromEntries(list.filter((row) => row.expiresAt > now).map((row) => [row.key, row.expiresAt]));
}

/** Sets (overwrites) a cooldown. */
export async function setCooldown(executor, userId, key, ms) {
  const db = executor ?? getDb();
  const expiresAt = new Date(Date.now() + ms);
  await db
    .insert(cooldowns)
    .values({ userId: String(userId), key, expiresAt })
    .onConflictDoUpdate({ target: [cooldowns.userId, cooldowns.key], set: { expiresAt } });
  return expiresAt;
}

/**
 * Atomically consumes a cooldown: succeeds only if none is active, otherwise
 * throws CooldownError. Safe against double-clicks and parallel shards.
 */
export async function useCooldown(executor, userId, key, ms, vars = {}) {
  const db = executor ?? getDb();
  const expiresAt = new Date(Date.now() + ms);
  const [row] = await db
    .insert(cooldowns)
    .values({ userId: String(userId), key, expiresAt })
    .onConflictDoUpdate({
      target: [cooldowns.userId, cooldowns.key],
      set: { expiresAt },
      setWhere: sql`${cooldowns.expiresAt} <= now()`,
    })
    .returning({ expiresAt: cooldowns.expiresAt });
  if (row) return row.expiresAt;
  const active = await getCooldown(db, userId, key);
  throw new CooldownError(active ?? expiresAt, { key, ...vars });
}

export async function clearCooldown(executor, userId, key) {
  const db = executor ?? getDb();
  const where = key
    ? and(eq(cooldowns.userId, String(userId)), eq(cooldowns.key, key))
    : eq(cooldowns.userId, String(userId));
  await db.delete(cooldowns).where(where);
}

export async function purgeExpiredCooldowns(executor) {
  const db = executor ?? getDb();
  await db.delete(cooldowns).where(lte(cooldowns.expiresAt, new Date()));
}
