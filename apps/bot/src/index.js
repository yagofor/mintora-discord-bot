import { fileURLToPath } from 'node:url';
import { getEnv, requireEnv } from '@mintora/config';
import { createLogger } from '@mintora/core';
import { syncApplicationEmojis } from '@mintora/discord-ui/emoji-sync.js';
import { ShardingManager } from 'discord.js';
import { backoff, isNetworkError, sleep } from './lib/network.js';

/**
 * Process manager: spawns one child process per shard. Shard count is
 * `auto` (Discord recommended) unless SHARD_COUNT is set.
 */
requireEnv('DISCORD_TOKEN');
const env = getEnv();
const log = createLogger('manager');

const manager = new ShardingManager(fileURLToPath(new URL('./shard.js', import.meta.url)), {
  token: env.DISCORD_TOKEN,
  totalShards: env.SHARD_COUNT === 'auto' ? 'auto' : Number(env.SHARD_COUNT),
  respawn: true,
  mode: 'process',
});

manager.on('shardCreate', (shard) => {
  log.info({ shard: shard.id }, 'shard launched');
  shard.on('death', () => log.warn({ shard: shard.id }, 'shard died — respawning'));
  // A respawned shard that dies again before it is ready is respawned by
  // discord.js once more; without a listener that 'error' crashed the manager.
  shard.on('error', (error) => log.error({ err: error, shard: shard.id }, 'shard error'));
});

// Custom emojis: upload / update the Mintora set in the background (shards pick up the ids).
if (env.EMOJI_SYNC) {
  syncApplicationEmojis({ log })
    .then((stats) => log.info(stats, 'custom emojis synced'))
    .catch((error) => log.warn({ err: error }, 'custom emoji sync failed — Unicode emojis stay in use'));
}

/**
 * Spawns every shard. When Discord cannot be reached (connection timeouts
 * while fetching the recommended shard count, a shard dying before it is
 * ready) the manager waits and retries instead of exiting into a crash loop.
 */
async function spawnShards() {
  for (let attempt = 0; ; attempt++) {
    try {
      await manager.spawn({ timeout: 120_000 });
      return;
    } catch (error) {
      const wait = backoff(attempt);
      log.error(
        { err: error, attempt: attempt + 1, retryInMs: wait, network: isNetworkError(error) },
        'spawning shards failed — retrying',
      );
      for (const shard of manager.shards.values()) {
        shard.removeAllListeners('death');
        shard.kill();
      }
      manager.shards.clear();
      await sleep(wait);
    }
  }
}

await spawnShards();
log.info({ shards: manager.totalShards }, 'all shards spawned');

const shutdown = async () => {
  log.info('shutting down');
  for (const shard of manager.shards.values()) shard.kill();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('unhandledRejection', (error) => log.error({ err: error }, 'unhandled rejection'));
