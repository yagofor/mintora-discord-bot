import { getEnv, requireEnv } from '@mintora/config';
import { bans, createLogger, effects, guilds, logs, monetary, notifier, settings } from '@mintora/core';
import { CHANNELS, listen } from '@mintora/db';
import { createNotifier, loadCustomEmojis, startCustomEmojiRefresh } from '@mintora/discord-ui';
import { createClient } from './client.js';
import { registerEvents } from './events/index.js';
import { loadRegistry } from './framework/registry.js';
import { createRouter } from './framework/router.js';
import { registerHooks } from './lib/hooks.js';
import { isNetworkError, retryOnNetwork } from './lib/network.js';

requireEnv('DISCORD_TOKEN');
const env = getEnv();
const log = createLogger('shard');

await settings.loadSettings();
await settings.watchSettings();
await effects.refreshEffects().catch(() => {});
await loadCustomEmojis().catch(() => {});
startCustomEmojiRefresh();
monetary.startMonetaryRefresh();
logs.startCommandLogFlusher();
guilds.startGuildUserFlusher();
notifier.setNotifier(createNotifier({ token: env.DISCORD_TOKEN }));
await listen([CHANNELS.bans], (_channel, payload) => bans.invalidateBan(payload?.userId));

const registry = await loadRegistry();
registerHooks(registry);
const router = createRouter(registry);

async function start(withMembers = true) {
  const client = createClient({ members: withMembers });
  client.registry = registry;
  client.membersIntent = withMembers;
  registerEvents(client, { registry, router });
  try {
    // Discord unreachable (timeouts, connection resets): keep trying with
    // backoff rather than dying before ready and crash-looping the manager.
    await retryOnNetwork(() => client.login(env.DISCORD_TOKEN), { log, what: 'login' });
    return client;
  } catch (error) {
    const disallowed = /disallowed intent/i.test(String(error?.message)) || error?.code === 4014;
    if (withMembers && disallowed) {
      log.warn(
        'The "Server Members" privileged intent is disabled in the Developer Portal — starting without it. ' +
          'Support-server welcome messages and member role sync are limited until it is enabled.',
      );
      client.destroy();
      return start(false);
    }
    throw error;
  }
}

const client = await start();

const shutdown = async () => {
  await logs.flushCommandLogs().catch(() => {});
  await guilds.flushGuildUsers().catch(() => {});
  await client.destroy();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('unhandledRejection', (error) => log.error({ err: error }, 'unhandled rejection'));
// A dropped socket (e.g. `read ECONNRESET` on a REST or database connection)
// used to kill the shard. Network errors are logged and the gateway reconnects
// by itself; anything else is still fatal so the process restarts cleanly.
process.on('uncaughtException', (error) => {
  if (isNetworkError(error)) {
    log.error({ err: error }, 'uncaught network error — continuing');
    return;
  }
  log.fatal({ err: error }, 'uncaught exception');
  process.exit(1);
});
