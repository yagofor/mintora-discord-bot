import { getEnv } from '@mintora/config';
import { setting, updateSetting } from '../settings/index.js';

/**
 * Where the support server lives and which of its channels / roles / panel
 * messages the bot manages. Ids are stored in the `support` setting so the
 * bot, the worker and the panel all see the same layout.
 */
export const supportGuildId = () => getEnv().SUPPORT_GUILD_ID || null;
export const isSupportGuild = (guildId) => Boolean(guildId) && guildId === supportGuildId();
export const supportLocales = () => getEnv().SUPPORT_LOCALES ?? ['en'];
/** Language of automatic posts (first configured support locale). */
export const supportLocale = () => supportLocales()[0] ?? 'en';

export const supportChannel = (key) => setting('support').channels?.[key] ?? null;
export const supportRole = (key) => setting('support').roles?.[key] ?? null;
export const supportMessage = (key) => setting('support').messages?.[key] ?? null;

/** Merges newly created / found ids into the stored layout. */
export async function saveSupportLayout({ channels = {}, roles = {}, messages = {} }, { actorId } = {}) {
  return updateSetting('support', { channels, roles, messages }, { actorId });
}
