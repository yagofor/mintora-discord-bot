/**
 * Notification port. Core services emit typed notifications (ban, giveaway
 * win, loan overdue…) without knowing how they are delivered. The bot, the
 * worker and the panel plug in a Discord REST implementation at startup.
 */
import { users } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { createLogger } from '../logger.js';
import { categoryForNotification, isNotificationEnabled } from '../notifications/prefs.js';

let implementation = null;
let settingsLoader = null;
let inboxWriter = null;
const sent = [];

/** @param {{ notify: (type: string, data: object) => Promise<{ delivered: boolean }> } | null} notifier */
export function setNotifier(notifier) {
  implementation = notifier;
}

/** Test hook: overrides the DB lookup of `users.settings` for user DMs. */
export function setNotifierSettingsLoader(loader) {
  settingsLoader = loader;
}

/** Test hook: overrides inbox persistence when a DM is opted-out or undeliverable. */
export function setNotifierInboxWriter(writer) {
  inboxWriter = writer;
}

export const hasNotifier = () => Boolean(implementation);

/**
 * Notifications about money or items that reached the player without them
 * doing anything. When the DM cannot be delivered (DMs closed, no shared
 * server…) or the player muted DMs for that category, they wait in a small
 * inbox and are shown after the player's next command, so money never shows
 * up unexplained.
 */
export const INBOX_TYPES = new Set([
  'season_prize',
  'lottery_win',
  'contract_payout',
  'giveaway_won',
  'auction_sold',
  'deposit_matured',
  'referral_reward',
  'transfer_received',
  'ipo_allocated',
  'wealth_tax',
  'robbed',
  'loan_overdue',
  'loan_default',
  'vote_thanks',
]);
export const INBOX_MAX = 10;

const plain = (value) =>
  JSON.parse(JSON.stringify(value, (_key, entry) => (typeof entry === 'bigint' ? entry.toString() : entry)));

async function loadUserSettings(userId) {
  if (settingsLoader) return settingsLoader(String(userId));
  const [row] = await getDb()
    .select({ settings: users.settings })
    .from(users)
    .where(eq(users.id, String(userId)));
  return row?.settings ?? null;
}

async function keepInInbox(type, data) {
  const entry = plain({ type, data, at: new Date().toISOString() });
  await getDb()
    .update(users)
    .set({
      flags: sql`jsonb_set(${users.flags}, '{inbox}', (
        SELECT COALESCE(jsonb_agg(item), '[]'::jsonb) FROM (
          SELECT item FROM jsonb_array_elements(COALESCE(${users.flags}->'inbox', '[]'::jsonb) || ${JSON.stringify([entry])}::jsonb) AS item
          ORDER BY item->>'at' DESC LIMIT ${INBOX_MAX}
        ) recent
      ))`,
    })
    .where(eq(users.id, String(data.userId)));
}

async function recordInbox(type, data) {
  if (inboxWriter) return inboxWriter(type, data);
  return keepInInbox(type, data);
}

/** Takes (and clears) a player's undelivered notifications, oldest first. */
export async function takeInbox(userId, db = getDb()) {
  const result = await db.execute(
    sql`UPDATE ${users} u SET flags = u.flags - 'inbox'
        FROM (SELECT flags->'inbox' AS inbox FROM ${users} WHERE id = ${String(userId)} FOR UPDATE) old
        WHERE u.id = ${String(userId)} AND old.inbox IS NOT NULL
        RETURNING old.inbox AS inbox`,
  );
  const inbox = result.rows?.[0]?.inbox ?? [];
  return [...inbox].sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

/** Delivers a notification. Never throws; returns `{ delivered }`. */
export async function notify(type, data) {
  const hasInlineSettings = Boolean(data && typeof data === 'object' && Object.hasOwn(data, '_settings'));
  const inlineSettings = hasInlineSettings ? data._settings : undefined;
  const payload = hasInlineSettings ? (({ _settings: _, ...rest }) => rest)(data) : data;
  const isUserDm = Boolean(payload?.userId && !payload.channelId);

  if (isUserDm && categoryForNotification(type, payload)) {
    let userSettings = inlineSettings;
    if (!hasInlineSettings) {
      try {
        userSettings = await loadUserSettings(payload.userId);
      } catch {
        userSettings = null;
      }
    }
    if (!isNotificationEnabled(type, payload, userSettings)) {
      if (INBOX_TYPES.has(type)) await recordInbox(type, payload).catch(() => {});
      return { delivered: false, reason: 'opted-out' };
    }
  }

  if (process.env.NODE_ENV === 'test') sent.push({ type, data: payload });
  if (!implementation) return { delivered: false, reason: 'no-notifier' };
  let result;
  try {
    result = await implementation.notify(type, payload);
  } catch (error) {
    result = { delivered: false, reason: 'error', error: error?.message };
  }
  // Undelivered DMs (closed DMs, no shared server, network) used to vanish
  // silently; log them so "the player never heard about it" can be checked.
  if (result && result.delivered === false) {
    createLogger('notify').warn(
      {
        type,
        userId: payload?.userId,
        channelId: payload?.channelId,
        reason: result.reason,
        error: result.error,
      },
      'notification not delivered',
    );
    if (isUserDm && INBOX_TYPES.has(type) && ['discord-error', 'error'].includes(result.reason))
      await recordInbox(type, payload).catch(() => {});
  }
  return result;
}

/** Test helper: notifications captured in this process. */
export function sentNotifications() {
  return sent;
}

export function clearSentNotifications() {
  sent.length = 0;
}
