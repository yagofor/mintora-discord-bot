import { getEnv } from '@mintora/config';
import { createLogger, guilds } from '@mintora/core';
import { getDb, shardStatus } from '@mintora/db';
import { Events } from 'discord.js';
import { registerAssistant } from '../assistant/index.js';
import { loadCommandIds } from '../lib/mentions.js';
import { startPresence } from '../lib/presence.js';
import { registerSupportEvents } from '../support/events.js';

const log = createLogger('events');

async function heartbeat(client) {
  const shardId = client.shard?.ids?.[0] ?? 0;
  const memoryMb = Math.round(process.memoryUsage().rss / 1_048_576);
  const users = client.guilds.cache.reduce((sum, guild) => sum + (guild.memberCount ?? 0), 0);
  const values = {
    shardId,
    status: client.isReady() ? 'ready' : 'connecting',
    guilds: client.guilds.cache.size,
    users,
    ping: Math.max(0, Math.round(client.ws.ping)),
    memoryMb,
    updatedAt: new Date(),
  };
  await getDb()
    .insert(shardStatus)
    .values({ ...values, startedAt: new Date() })
    .onConflictDoUpdate({ target: shardStatus.shardId, set: values })
    .catch(() => {});
}

/**
 * @param {import('discord.js').Client} client
 */
export function registerEvents(client, { router, registry }) {
  client.once(Events.ClientReady, async (ready) => {
    log.info({ user: ready.user.tag, guilds: ready.guilds.cache.size, shard: ready.shard?.ids }, 'ready');
    startPresence(ready);
    await loadCommandIds(ready).catch((error) => log.warn({ err: error }, 'could not load command ids'));
    for (const guild of ready.guilds.cache.values()) {
      await guilds.upsertGuild(guild).catch(() => {});
      if (await guilds.isGuildBlacklisted(guild.id)) await guild.leave().catch(() => {});
    }
    await heartbeat(ready);
    const timer = setInterval(() => heartbeat(ready), 30_000);
    timer.unref?.();
  });

  client.on(Events.InteractionCreate, router);
  if (registry) registerAssistant(client, { registry });

  client.on(Events.GuildCreate, async (guild) => {
    if (await guilds.isGuildBlacklisted(guild.id)) {
      log.info({ guild: guild.id }, 'left blacklisted guild');
      await guild.leave().catch(() => {});
      return;
    }
    await guilds.upsertGuild(guild).catch(() => {});
    log.info({ guild: guild.id, members: guild.memberCount }, 'joined guild');
  });

  client.on(Events.GuildDelete, async (guild) => {
    if (!guild.available) return;
    await guilds.markGuildLeft(guild.id).catch(() => {});
  });

  client.on(Events.Error, (error) => log.error({ err: error }, 'client error'));
  client.on(Events.Warn, (message) => log.warn(message));
  client.on(Events.ShardError, (error) => log.error({ err: error }, 'shard error'));

  if (getEnv().SUPPORT_GUILD_ID) registerSupportEvents(client);
}
