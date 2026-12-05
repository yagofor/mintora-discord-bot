/** Uploads the Mintora emoji set as application emojis: pnpm emojis:sync [-- --force] */
import { closeDb } from '@mintora/db';
import { syncApplicationEmojis } from '../src/emoji-sync.js';

try {
  const stats = await syncApplicationEmojis({ force: process.argv.includes('--force') });
  console.log('✔ emojis synced', stats);
} catch (error) {
  console.error('✖ emoji sync failed:', error.message);
  process.exitCode = 1;
} finally {
  await closeDb();
}
