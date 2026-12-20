import { reminders, users } from '@mintora/db';
import { and, eq, lte, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { DAILY_COOLDOWN } from '../economy/rewards.js';
import { resolveNotificationPrefs } from '../notifications/prefs.js';
import { notify } from '../ports/notifier.js';
import { energyOf, userLocale } from '../users/index.js';

/**
 * Opt-in DM reminders ("your daily reward is ready", "energy is full").
 * One pending reminder per kind and user; the worker delivers due ones and
 * skips reminders that no longer apply.
 */
export const REMINDER_KINDS = Object.freeze(['daily', 'energy', 'vote']);

export const remindersEnabled = (user) => {
  const prefs = resolveNotificationPrefs(user?.settings);
  return prefs.reminderDaily || prefs.reminderEnergy;
};
/** Per-kind reminder opt-in (`daily`, `energy`, `vote`), with legacy fallback. */
export const reminderEnabled = (user, kind) => {
  const prefs = resolveNotificationPrefs(user?.settings);
  if (kind === 'daily') return prefs.reminderDaily;
  if (kind === 'energy') return prefs.reminderEnergy;
  if (kind === 'vote') return prefs.reminderVote;
  return false;
};

export async function scheduleReminder(executor, userId, kind, dueAt, meta = {}) {
  if (!REMINDER_KINDS.includes(kind) || !dueAt) return null;
  const db = executor ?? getDb();
  const [user] = await db
    .select({ settings: users.settings })
    .from(users)
    .where(eq(users.id, String(userId)));
  if (!reminderEnabled(user, kind)) return null;
  const [row] = await db
    .insert(reminders)
    .values({ userId: String(userId), kind, dueAt, meta })
    .onConflictDoUpdate({
      target: [reminders.userId, reminders.kind],
      targetWhere: sql`sent = false`,
      set: { dueAt, meta },
    })
    .returning();
  return row;
}

export async function cancelReminder(executor, userId, kind) {
  const db = executor ?? getDb();
  await db
    .delete(reminders)
    .where(and(eq(reminders.userId, String(userId)), eq(reminders.kind, kind), eq(reminders.sent, false)));
}

/** Still relevant? (the user may have claimed / spent energy meanwhile) */
function stillDue(user, reminder, now) {
  if (!reminderEnabled(user, reminder.kind)) return false;
  if (reminder.kind === 'daily') return !user.lastDailyAt || now - user.lastDailyAt >= DAILY_COOLDOWN;
  if (reminder.kind === 'energy') return energyOf(user, now).energy >= user.energyMax;
  if (reminder.kind === 'vote') {
    const lastAt = user.flags?.vote?.lastAt ? new Date(user.flags.vote.lastAt) : null;
    return !lastAt || now - lastAt >= 12 * 3_600_000;
  }
  return true;
}

/** Worker: delivers due reminders. */
export async function sendDueReminders({ db = getDb(), now = new Date(), limit = 200 } = {}) {
  const due = await db
    .select()
    .from(reminders)
    .where(and(eq(reminders.sent, false), lte(reminders.dueAt, now)))
    .limit(limit);
  let sent = 0;
  for (const reminder of due) {
    const [claimed] = await db
      .update(reminders)
      .set({ sent: true })
      .where(and(eq(reminders.id, reminder.id), eq(reminders.sent, false)))
      .returning();
    if (!claimed) continue;
    const [user] = await db.select().from(users).where(eq(users.id, reminder.userId));
    if (!user || !stillDue(user, reminder, now)) continue;
    const result = await notify('reminder', {
      userId: user.id,
      locale: userLocale(user),
      kind: reminder.kind,
      meta: reminder.meta,
      _settings: user.settings,
    });
    if (result.delivered !== false) sent++;
  }
  return { due: due.length, sent };
}

/** Purges delivered reminders older than a week. */
export async function purgeReminders({ db = getDb() } = {}) {
  await db
    .delete(reminders)
    .where(and(eq(reminders.sent, true), lte(reminders.dueAt, new Date(Date.now() - 7 * 86_400_000))));
}
