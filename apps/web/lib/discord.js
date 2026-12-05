import { getEnv } from '@mintora/config';
import { supportLocale } from '@mintora/core/support/config.js';
import { createNotifier, formatter } from '@mintora/discord-ui';
import { translator } from '@mintora/i18n';

let api;

/** Discord REST client of the panel (null without a bot token). */
export function discordApi() {
  if (!getEnv().DISCORD_TOKEN) return null;
  api ??= createNotifier({ token: getEnv().DISCORD_TOKEN });
  return api;
}

/** Translator + Discord formatter in the support server language (for posted cards). */
export function supportI18n() {
  const locale = supportLocale();
  return { t: translator(locale), f: formatter(locale), locale };
}
