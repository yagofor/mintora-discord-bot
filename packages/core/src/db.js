import { getDb } from '@mintora/db';
import { sql } from 'drizzle-orm';

export { getDb };

/**
 * Runs `fn` inside the given transaction, or opens a new one.
 * Services accept an optional `tx` so they can be composed atomically.
 * @template T
 * @param {any} tx
 * @param {(tx: any) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withTx(tx, fn) {
  if (tx) return fn(tx);
  return getDb().transaction(fn);
}

/** Executes raw SQL and returns rows. */
export async function rows(executor, query) {
  const result = await (executor ?? getDb()).execute(query);
  return result.rows ?? result;
}

export async function one(executor, query) {
  const list = await rows(executor, query);
  return list[0] ?? null;
}

/** Transaction-scoped advisory lock (released on commit/rollback). */
export async function advisoryXactLock(tx, key) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`);
}

/** Session-level try lock — used by the worker to guarantee a single instance per job. */
export async function tryAdvisoryLock(executor, key) {
  const row = await one(executor, sql`SELECT pg_try_advisory_lock(hashtext(${key})) AS locked`);
  return Boolean(row?.locked);
}

export async function advisoryUnlock(executor, key) {
  await (executor ?? getDb()).execute(sql`SELECT pg_advisory_unlock(hashtext(${key}))`);
}
