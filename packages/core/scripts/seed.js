import { closeDb, getDb } from '@mintora/db';
import { seedAll } from '../src/bootstrap/index.js';

try {
  const report = await seedAll({ db: getDb() });
  for (const [step, value] of Object.entries(report)) console.log(`✔ ${step}:`, value);
} catch (error) {
  console.error('✖ seed failed:', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
