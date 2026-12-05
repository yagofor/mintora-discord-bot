/**
 * Support-server template. Setup is idempotent: every channel and role is
 * matched by its stored id or name, missing ones are created and nothing is
 * ever deleted. Names are i18n keys under `support:template.*`.
 *
 * Channel access:
 *  public   — everyone can read, nobody but staff can write
 *  verified — only verified members can read and write
 *  board    — verified members can read, only the bot / staff write
 *  staff    — staff only
 *  language — only members with the channel's language role (and staff)
 *
 * The server is global: shared channels use the primary support language
 * (SUPPORT_LOCALES[0], English by default) and every supported language has
 * its own lounge in the "Global lounges" category, unlocked by the language
 * role members pick (or get automatically from their Discord language).
 */
export const SUPPORT_ROLES = Object.freeze([
  { key: 'staff', color: 0x3eb489, hoist: true },
  { key: 'champion', color: 0xf5b301, hoist: true },
  { key: 'top10', color: 0xd4af37, hoist: true },
  { key: 'supporter', color: 0xff73fa, hoist: true },
  { key: 'level_100', color: 0xe74c3c, level: 100 },
  { key: 'level_75', color: 0xe67e22, level: 75 },
  { key: 'level_50', color: 0x9b59b6, level: 50 },
  { key: 'level_25', color: 0x3498db, level: 25 },
  { key: 'level_10', color: 0x2ecc71, level: 10 },
  { key: 'verified', color: 0 },
  { key: 'ping_giveaways', selfAssign: 'ping', emoji: '🎉' },
  { key: 'ping_events', selfAssign: 'ping', emoji: '🎮' },
  { key: 'ping_news', selfAssign: 'ping', emoji: '📰' },
  { key: 'ping_updates', selfAssign: 'ping', emoji: '🛠️' },
  { key: 'lang_tr', selfAssign: 'language', emoji: '🇹🇷' },
  { key: 'lang_en', selfAssign: 'language', emoji: '🇬🇧' },
  { key: 'lang_de', selfAssign: 'language', emoji: '🇩🇪' },
  { key: 'lang_es', selfAssign: 'language', emoji: '🇪🇸' },
  { key: 'lang_fr', selfAssign: 'language', emoji: '🇫🇷' },
  { key: 'lang_pt', selfAssign: 'language', emoji: '🇧🇷' },
  { key: 'lang_ru', selfAssign: 'language', emoji: '🇷🇺' },
]);

export const LEVEL_ROLES = Object.freeze(
  SUPPORT_ROLES.filter((role) => role.level).sort((a, b) => b.level - a.level),
);

/** Language lounges: one per supported language, visible to its language role. */
export const LANGUAGE_LOUNGES = Object.freeze([
  { key: 'lounge_en', role: 'lang_en', locale: 'en' },
  { key: 'lounge_tr', role: 'lang_tr', locale: 'tr' },
  { key: 'lounge_de', role: 'lang_de', locale: 'de' },
  { key: 'lounge_es', role: 'lang_es', locale: 'es' },
  { key: 'lounge_fr', role: 'lang_fr', locale: 'fr' },
  { key: 'lounge_pt', role: 'lang_pt', locale: 'pt-BR' },
  { key: 'lounge_ru', role: 'lang_ru', locale: 'ru' },
]);

/** Supported bot language → language role key. */
export const LOCALE_ROLES = Object.freeze(
  Object.fromEntries(LANGUAGE_LOUNGES.map((lounge) => [lounge.locale, lounge.role])),
);

export const SUPPORT_CATEGORIES = Object.freeze([
  {
    key: 'info',
    channels: [
      { key: 'welcome', access: 'public' },
      { key: 'rules', access: 'public' },
      { key: 'announcements', access: 'public' },
      { key: 'changelog', access: 'public' },
      { key: 'roles', access: 'board' },
    ],
  },
  {
    key: 'community',
    channels: [
      { key: 'general', access: 'verified' },
      { key: 'commands', access: 'verified' },
      { key: 'suggestions', access: 'verified' },
    ],
  },
  {
    key: 'lounges',
    access: 'verified',
    channels: LANGUAGE_LOUNGES.map((lounge) => ({ key: lounge.key, access: 'language', role: lounge.role })),
  },
  {
    key: 'economy',
    channels: [
      { key: 'news', access: 'board' },
      { key: 'events', access: 'board' },
      { key: 'giveaways', access: 'board' },
      { key: 'leaderboard', access: 'board' },
    ],
  },
  {
    key: 'help',
    channels: [
      { key: 'tickets', access: 'board' },
      { key: 'guide', access: 'board' },
    ],
  },
  {
    key: 'staff',
    channels: [
      { key: 'modlog', access: 'staff' },
      { key: 'appeals', access: 'staff' },
      { key: 'status', access: 'staff' },
    ],
  },
  {
    key: 'stats',
    channels: [
      { key: 'stat_players', type: 'voice', access: 'public' },
      { key: 'stat_servers', type: 'voice', access: 'public' },
      { key: 'stat_cpi', type: 'voice', access: 'public' },
    ],
  },
]);

export const SUPPORT_CHANNELS = Object.freeze(
  SUPPORT_CATEGORIES.flatMap((category) =>
    category.channels.map((channel) => ({ ...channel, category: category.key })),
  ),
);

export const TICKET_CATEGORIES = Object.freeze([
  { key: 'help', emoji: '❓' },
  { key: 'bug', emoji: '🐞' },
  { key: 'appeal', emoji: '⚖️' },
  { key: 'report', emoji: '🚩' },
  { key: 'other', emoji: '💬' },
]);

/** Minimum Discord account age (days) for the verification button. */
export const VERIFY_MIN_ACCOUNT_DAYS = 3;
/** One-time bonus (real) for verifying in the support server. */
export const JOIN_BONUS = 5_000;
/** Inactive tickets close automatically after this many hours. */
export const TICKET_IDLE_HOURS = 48;
