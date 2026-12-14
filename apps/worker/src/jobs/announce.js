import { getEnv } from '@mintora/config';
import { createLogger } from '@mintora/core';
import { getDb } from '@mintora/core/db.js';
import { updateGuildConfig } from '@mintora/core/guilds/index.js';
import { guildConfigs } from '@mintora/db';
import { createNotifier, formatter } from '@mintora/discord-ui';
import { SUPPORTED_LOCALES, translator } from '@mintora/i18n';
import { and, eq, isNotNull } from 'drizzle-orm';

/**
 * Server announcements: bot updates and season results are posted to the
 * channel each server picked in `/server` (announceChannelId), in that
 * server's language. A channel that no longer exists (or that the bot can no
 * longer post in) is cleared so it is not retried forever.
 */
const log = createLogger('announce');
let discord;
const rest = () => {
  discord ??= createNotifier({ token: getEnv().DISCORD_TOKEN });
  return discord;
};

/** Discord errors that mean the announcement channel is unusable for good. */
const CHANNEL_GONE = new Set([
  10003 /* Unknown Channel */, 50001 /* Missing Access */, 50013 /* Missing Permissions */,
]);
const PAUSE_MS = 250;

export const guildLocale = (config) => {
  const fallback = getEnv().DEFAULT_LOCALE ?? 'en';
  return SUPPORTED_LOCALES.includes(config?.locale) ? config.locale : fallback;
};

/**
 * Sends `build({ t, f, locale })` to every active server with an announcement channel.
 * @returns {Promise<{ sent: number, failed: number, cleared: number }>}
 */
export async function announceToGuilds(build, { api = rest(), db = getDb(), pauseMs = PAUSE_MS } = {}) {
  if (!api.enabled) return { sent: 0, failed: 0, cleared: 0, skipped: true };
  const targets = await db
    .select()
    .from(guildConfigs)
    .where(and(eq(guildConfigs.active, true), isNotNull(guildConfigs.announceChannelId)));
  const stats = { sent: 0, failed: 0, cleared: 0 };
  for (const config of targets) {
    const locale = guildLocale(config);
    try {
      const payload = build({ t: translator(locale), f: formatter(locale), locale });
      if (!payload) continue;
      await api.send(config.announceChannelId, payload);
      stats.sent++;
    } catch (error) {
      stats.failed++;
      if (CHANNEL_GONE.has(error?.code)) {
        stats.cleared++;
        await updateGuildConfig(config.guildId, { announceChannelId: null }, { source: 'worker' }, db).catch(
          () => {},
        );
      }
      log.warn({ err: error, guild: config.guildId, code: error?.code }, 'announcement failed');
    }
    if (pauseMs) await new Promise((resolve) => setTimeout(resolve, pauseMs));
  }
  return stats;
}
