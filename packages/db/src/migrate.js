import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

export const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

/** Applies all pending SQL migrations. */
export async function runMigrations(db) {
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
}
