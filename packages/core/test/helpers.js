import { closeDb, getDb } from '@mintora/db';
import { sql } from 'drizzle-orm';
import { inject } from 'vitest';
import { runGenesis } from '../src/bootstrap/genesis.js';
import { syncAllContent } from '../src/content/sync.js';
import { __setEffectsForTests } from '../src/effects/index.js';
import { clearAccountCache } from '../src/ledger/accounts.js';
import { refreshMonetary } from '../src/monetary/index.js';
import { __resetSeasonCache } from '../src/progression/season.js';
import { __setSettingsForTests } from '../src/settings/index.js';
import { ensureUser } from '../src/users/index.js';

export const dbAvailable = () => inject('dbAvailable');

/** Truncates every table, re-runs genesis and content sync. */
export async function resetDatabase({ supply = 10_000_000_000n, content = true } = {}) {
  const db = getDb();
  const result = await db.execute(sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`);
  const tables = result.rows.map((row) => `"${row.tablename}"`).join(', ');
  if (tables) await db.execute(sql.raw(`TRUNCATE TABLE ${tables} RESTART IDENTITY CASCADE`));
  clearAccountCache();
  __setSettingsForTests({});
  __setEffectsForTests([]);
  __resetSeasonCache();
  await runGenesis({ db, supply });
  if (content) await syncAllContent(db);
  await refreshMonetary(db);
  return db;
}

let counter = 0;
/** Creates a user with a predictable snowflake (old enough to pass account-age checks). */
export async function createTestUser(overrides = {}) {
  counter++;
  const base = 100_000_000_000_000_000n + BigInt(counter);
  const user = await ensureUser(
    { id: String(base), username: `user${counter}`, ...overrides },
    { locale: 'en' },
  );
  return user;
}

export { closeDb, getDb };
