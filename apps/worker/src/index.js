import { getEnv } from '@mintora/config';
import { createLogger, effects, items, monetary, notifier, settings } from '@mintora/core';
import { createNotifier, loadCustomEmojis, startCustomEmojiRefresh } from '@mintora/discord-ui';
import pg from 'pg';
import { listJobs, runJob, startScheduler, stopScheduler } from './scheduler.js';
import './jobs/index.js';

const env = getEnv();
const log = createLogger('worker');

/**
 * Exactly one worker may run: a session-level advisory lock on a dedicated
 * connection is held for the lifetime of the process.
 */
async function acquireSingletonLock() {
  const client = new pg.Client({ connectionString: env.DATABASE_URL });
  await client.connect();
  const { rows } = await client.query("SELECT pg_try_advisory_lock(hashtext('mintora:worker')) AS locked");
  if (!rows[0].locked) {
    await client.end();
    return null;
  }
  return client;
}

const [, , command, jobName] = process.argv;

await settings.loadSettings();
await settings.watchSettings();
await monetary.refreshMonetary().catch(() => {});
await effects.refreshEffects().catch(() => {});
await items.loadItems().catch(() => {});
await loadCustomEmojis().catch(() => {});
startCustomEmojiRefresh();
monetary.startMonetaryRefresh();
notifier.setNotifier(createNotifier({ token: env.DISCORD_TOKEN }));

if (command === 'run') {
  // pnpm --filter @mintora/worker exec node src/index.js run monetary-tick
  const result = await runJob(jobName);
  console.log(result);
  process.exit(0);
}
if (command === 'list') {
  console.table(listJobs());
  process.exit(0);
}

const lock = await acquireSingletonLock();
if (!lock) {
  log.error('another worker instance is already running — exiting');
  process.exit(1);
}

startScheduler();
log.info('worker ready');

const shutdown = async () => {
  stopScheduler();
  await lock.end().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('unhandledRejection', (error) => log.error({ err: error }, 'unhandled rejection'));
