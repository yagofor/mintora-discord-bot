/**
 * Notification port. Core services emit typed notifications (ban, giveaway
 * win, loan overdue…) without knowing how they are delivered. The bot, the
 * worker and the panel plug in a Discord REST implementation at startup.
 */
let implementation = null;
const sent = [];

/** @param {{ notify: (type: string, data: object) => Promise<{ delivered: boolean }> } | null} notifier */
export function setNotifier(notifier) {
  implementation = notifier;
}

export const hasNotifier = () => Boolean(implementation);

/** Delivers a notification. Never throws; returns `{ delivered }`. */
export async function notify(type, data) {
  if (process.env.NODE_ENV === 'test') sent.push({ type, data });
  if (!implementation) return { delivered: false, reason: 'no-notifier' };
  try {
    return await implementation.notify(type, data);
  } catch (error) {
    return { delivered: false, reason: 'error', error: error?.message };
  }
}

/** Test helper: notifications captured in this process. */
export function sentNotifications() {
  return sent;
}

export function clearSentNotifications() {
  sent.length = 0;
}
