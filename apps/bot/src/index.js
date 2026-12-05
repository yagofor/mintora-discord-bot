import { fileURLToPath } from 'node:url';
import { getEnv, requireEnv } from '@mintora/config';
import { createLogger } from '@mintora/core';
import { syncApplicationEmojis } from '@mintora/discord-ui/emoji-sync.js';
import { ShardingManager } from 'discord.js';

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
});

// Custom emojis: upload / update the Mintora set in the background (shards pick up the ids).
if (env.EMOJI_SYNC) {
  syncApplicationEmojis({ log })
    .then((stats) => log.info(stats, 'custom emojis synced'))
    .catch((error) => log.warn({ err: error }, 'custom emoji sync failed — Unicode emojis stay in use'));
}

await manager.spawn({ timeout: 120_000 });
log.info({ shards: manager.totalShards }, 'all shards spawned');

const shutdown = async () => {
  log.info('shutting down');
  for (const shard of manager.shards.values()) shard.kill();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
