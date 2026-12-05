import { closeDb, getDb } from '../src/client.js';
import { runMigrations } from '../src/migrate.js';

const db = getDb();
try {
  await runMigrations(db);
  console.log('✔ migrations applied');
} catch (error) {
  console.error('✖ migration failed:', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
