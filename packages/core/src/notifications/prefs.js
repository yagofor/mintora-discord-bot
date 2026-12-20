/**
 * User DM notification preferences (stored under `users.settings.notifications`)
 * with backward compatibility for the legacy top-level keys (`dmTransfers`,
 * `reminders`, `voteReminders`).
 */

export const EVENT_CATEGORIES = Object.freeze(['transfers', 'banking', 'crime', 'markets', 'rewards']);
export const REMINDER_CATEGORIES = Object.freeze(['reminderDaily', 'reminderEnergy', 'reminderVote']);
export const NOTIFICATION_CATEGORIES = Object.freeze([...EVENT_CATEGORIES, ...REMINDER_CATEGORIES]);

export const DEFAULT_NOTIFICATION_PREFS = Object.freeze({
  transfers: true,
  banking: true,
  crime: true,
  markets: true,
  rewards: true,
  reminderDaily: false,
  reminderEnergy: false,
  reminderVote: false,
});

/** Moderation DMs are safety-critical and cannot be disabled by the user. */
export const ALWAYS_ON_TYPES = new Set(['ban', 'unban', 'ban_expired', 'appeal_result']);

export const TYPE_TO_CATEGORY = Object.freeze({
  transfer_received: 'transfers',
  deposit_matured: 'banking',
  loan_overdue: 'banking',
  loan_default: 'banking',
  wealth_tax: 'banking',
  robbed: 'crime',
  auction_sold: 'markets',
  ipo_allocated: 'markets',
  contract_payout: 'markets',
  season_prize: 'rewards',
  lottery_win: 'rewards',
  referral_reward: 'rewards',
  giveaway_won: 'rewards',
  vote_thanks: 'rewards',
});

export const REMINDER_KIND_TO_CATEGORY = Object.freeze({
  daily: 'reminderDaily',
  energy: 'reminderEnergy',
  vote: 'reminderVote',
});

export const NOTIFICATION_PRESETS = Object.freeze({
  all: Object.freeze({
    transfers: true,
    banking: true,
    crime: true,
    markets: true,
    rewards: true,
    reminderDaily: true,
    reminderEnergy: true,
    reminderVote: true,
  }),
  essential: Object.freeze({
    transfers: false,
    banking: true,
    crime: true,
    markets: false,
    rewards: false,
    reminderDaily: false,
    reminderEnergy: false,
    reminderVote: false,
  }),
  none: Object.freeze({
    transfers: false,
    banking: false,
    crime: false,
    markets: false,
    rewards: false,
    reminderDaily: false,
    reminderEnergy: false,
    reminderVote: false,
  }),
});

/** Returns the preference category for a notification, or null if always-on / uncategorised. */
export function categoryForNotification(type, data) {
  if (ALWAYS_ON_TYPES.has(type)) return null;
  if (type === 'reminder') return REMINDER_KIND_TO_CATEGORY[data?.kind] ?? 'reminderDaily';
  return TYPE_TO_CATEGORY[type] ?? null;
}

const pickBool = (preferred, legacy, fallback) => {
  if (typeof preferred === 'boolean') return preferred;
  if (typeof legacy === 'boolean') return legacy;
  return fallback;
};

/** Resolves effective notification toggles from `users.settings`, falling back to legacy keys. */
export function resolveNotificationPrefs(settings) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const n = s.notifications && typeof s.notifications === 'object' ? s.notifications : {};
  return {
    transfers: pickBool(n.transfers, s.dmTransfers, DEFAULT_NOTIFICATION_PREFS.transfers),
    banking: pickBool(n.banking, undefined, DEFAULT_NOTIFICATION_PREFS.banking),
    crime: pickBool(n.crime, undefined, DEFAULT_NOTIFICATION_PREFS.crime),
    markets: pickBool(n.markets, undefined, DEFAULT_NOTIFICATION_PREFS.markets),
    rewards: pickBool(n.rewards, undefined, DEFAULT_NOTIFICATION_PREFS.rewards),
    reminderDaily: pickBool(n.reminderDaily, s.reminders, DEFAULT_NOTIFICATION_PREFS.reminderDaily),
    reminderEnergy: pickBool(n.reminderEnergy, s.reminders, DEFAULT_NOTIFICATION_PREFS.reminderEnergy),
    reminderVote: pickBool(n.reminderVote, s.voteReminders, DEFAULT_NOTIFICATION_PREFS.reminderVote),
  };
}

/** True when a notification should be delivered to the user as a DM. */
export function isNotificationEnabled(type, data, settings) {
  if (data?.channelId) return true;
  if (ALWAYS_ON_TYPES.has(type)) return true;
  const category = categoryForNotification(type, data);
  if (!category) return true;
  return resolveNotificationPrefs(settings)[category] !== false;
}

/**
 * Produces a `users.settings` patch with the full `notifications` object and
 * synced legacy keys (`dmTransfers`, `reminders`, `voteReminders`).
 */
export function buildNotificationSettingsPatch(currentSettings, patch = {}) {
  const current = resolveNotificationPrefs(currentSettings);
  const next = {};
  for (const key of NOTIFICATION_CATEGORIES) {
    next[key] = typeof patch[key] === 'boolean' ? patch[key] : current[key];
  }
  return {
    notifications: next,
    dmTransfers: next.transfers,
    reminders: next.reminderDaily || next.reminderEnergy,
    voteReminders: next.reminderVote,
  };
}
