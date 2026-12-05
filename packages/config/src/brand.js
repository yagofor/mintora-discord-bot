import { getEnv } from './env.js';

/** Branding values used by every app. Configurable through the environment. */
export function brand() {
  const env = getEnv();
  return {
    botName: env.BOT_NAME,
    currencyName: env.CURRENCY_NAME,
    currencySymbol: env.CURRENCY_SYMBOL,
    currencyEmoji: env.CURRENCY_EMOJI || env.CURRENCY_SYMBOL,
    color: Number.parseInt(env.BRAND_COLOR.replace('#', ''), 16),
    colorHex: env.BRAND_COLOR,
    supportInvite: env.SUPPORT_INVITE_URL,
    contactEmail: env.CONTACT_EMAIL,
    panelUrl: env.PANEL_URL,
    /** Website link for bot buttons — null while WEB_LINKS_ENABLED is off. */
    webUrl: env.WEB_LINKS_ENABLED && env.PANEL_URL?.startsWith('https://') ? env.PANEL_URL : null,
  };
}

/**
 * Permissions the bot asks for when it is added to a server: View Channels,
 * Send Messages, Send Messages in Threads, Embed Links, Attach Files (charts
 * and cards are images), Read Message History, Use External Emojis and Use
 * Application Commands. Keep in sync with docs/DEPLOY.md.
 */
export const INVITE_PERMISSIONS = '277025770496';

/** "Add to server" link for the bot (bot + slash command scopes). */
export function inviteUrl(clientId = getEnv().DISCORD_CLIENT_ID) {
  if (!clientId) return null;
  const params = new URLSearchParams({
    client_id: clientId,
    scope: 'bot applications.commands',
    permissions: INVITE_PERMISSIONS,
    integration_type: '0',
  });
  return `https://discord.com/oauth2/authorize?${params}`;
}
