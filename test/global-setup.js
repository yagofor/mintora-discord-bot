import { sql } from 'drizzle-orm';
import { createDb } from '../packages/db/src/client.js';
import { runMigrations } from '../packages/db/src/migrate.js';

/**
 * Recreates the test database schema once per run. When PostgreSQL is not
 * reachable, DB-backed tests are skipped instead of failing.
 */
export default async function setup({ provide }) {
  const url = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/mintora_test';
  let available = false;
  try {
    const db = createDb(url, { max: 2 });
    await db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`);
    await db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
    await db.execute(sql`CREATE SCHEMA public`);
    await runMigrations(db);
    await db.$pool.end();
    available = true;
  } catch (error) {
    console.warn(`[test] PostgreSQL unavailable (${error.message}) — database tests will be skipped`);
  }
  provide('dbAvailable', available);
  provide('dbUrl', url);
}
