import { getEnv } from '@mintora/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema/index.js';

let pool;
let db;

/**
 * Creates a new Drizzle instance bound to its own pool.
 * @param {string} connectionString
 * @param {{ max?: number }} [options]
 */
export function createDb(connectionString, options = {}) {
  const ownPool = new pg.Pool({
    connectionString,
    max: options.max ?? 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  ownPool.on('error', (error) => {
    console.error('[db] idle client error', error.message);
  });
  const instance = drizzle(ownPool, { schema });
  instance.$pool = ownPool;
  return instance;
}

/** Shared database instance for the current process. */
export function getDb() {
  if (!db) {
    const env = getEnv();
    db = createDb(env.DATABASE_URL, { max: env.DATABASE_POOL_MAX });
    pool = db.$pool;
  }
  return db;
}

/** Replaces the shared instance (tests). */
export function setDb(instance) {
  db = instance;
  pool = instance?.$pool;
}

export async function closeDb() {
  if (pool) await pool.end().catch(() => {});
  pool = undefined;
  db = undefined;
}

export { schema };
