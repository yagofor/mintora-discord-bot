import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALWAYS_ON_TYPES,
  buildNotificationSettingsPatch,
  categoryForNotification,
  DEFAULT_NOTIFICATION_PREFS,
  isNotificationEnabled,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_PRESETS,
  resolveNotificationPrefs,
} from '../src/notifications/prefs.js';
import {
  clearSentNotifications,
  INBOX_TYPES,
  notify,
  sentNotifications,
  setNotifier,
  setNotifierInboxWriter,
  setNotifierSettingsLoader,
} from '../src/ports/notifier.js';

describe('notification preferences', () => {
  it('applies defaults when settings are empty', () => {
    expect(resolveNotificationPrefs(undefined)).toEqual(DEFAULT_NOTIFICATION_PREFS);
    expect(resolveNotificationPrefs({})).toEqual(DEFAULT_NOTIFICATION_PREFS);
  });

  it('falls back to legacy dmTransfers, reminders, and voteReminders keys', () => {
    expect(
      resolveNotificationPrefs({
        dmTransfers: false,
        reminders: true,
        voteReminders: true,
      }),
    ).toEqual({
      ...DEFAULT_NOTIFICATION_PREFS,
      transfers: false,
      reminderDaily: true,
      reminderEnergy: true,
      reminderVote: true,
    });
  });

  it('prefers users.settings.notifications over legacy keys when both exist', () => {
    const prefs = resolveNotificationPrefs({
      dmTransfers: true,
      reminders: true,
      voteReminders: false,
      notifications: {
        transfers: false,
        reminderDaily: true,
        reminderEnergy: false,
        reminderVote: true,
      },
    });
    expect(prefs.transfers).toBe(false);
    expect(prefs.reminderDaily).toBe(true);
    expect(prefs.reminderEnergy).toBe(false);
    expect(prefs.reminderVote).toBe(true);
    expect(prefs.banking).toBe(true);
  });

  it('syncs legacy keys when building a settings patch', () => {
    const patch = buildNotificationSettingsPatch(
      { dmTransfers: true },
      { transfers: false, reminderDaily: true, reminderEnergy: false, reminderVote: true },
    );
    expect(patch.dmTransfers).toBe(false);
    expect(patch.reminders).toBe(true);
    expect(patch.voteReminders).toBe(true);
    expect(patch.notifications).toEqual({
      ...DEFAULT_NOTIFICATION_PREFS,
      transfers: false,
      reminderDaily: true,
      reminderEnergy: false,
      reminderVote: true,
    });

    const cleared = buildNotificationSettingsPatch(patch, { reminderDaily: false, reminderVote: false });
    expect(cleared.reminders).toBe(false);
    expect(cleared.voteReminders).toBe(false);
  });

  it('maps every user DM type to the expected category and keeps moderation always on', () => {
    expect(categoryForNotification('transfer_received')).toBe('transfers');
    for (const type of ['deposit_matured', 'loan_overdue', 'loan_default', 'wealth_tax']) {
      expect(categoryForNotification(type)).toBe('banking');
    }
    expect(categoryForNotification('robbed')).toBe('crime');
    for (const type of ['auction_sold', 'ipo_allocated', 'contract_payout']) {
      expect(categoryForNotification(type)).toBe('markets');
    }
    for (const type of ['season_prize', 'lottery_win', 'referral_reward', 'giveaway_won', 'vote_thanks']) {
      expect(categoryForNotification(type)).toBe('rewards');
    }
    expect(categoryForNotification('reminder', { kind: 'daily' })).toBe('reminderDaily');
    expect(categoryForNotification('reminder', { kind: 'energy' })).toBe('reminderEnergy');
    expect(categoryForNotification('reminder', { kind: 'vote' })).toBe('reminderVote');

    for (const type of ALWAYS_ON_TYPES) {
      expect(categoryForNotification(type)).toBeNull();
      expect(isNotificationEnabled(type, { userId: '1' }, { notifications: NOTIFICATION_PRESETS.none })).toBe(
        true,
      );
    }
    expect(NOTIFICATION_CATEGORIES).toHaveLength(8);
  });

  it('includes loan_overdue and giveaway_won in INBOX_TYPES', () => {
    expect(INBOX_TYPES.has('loan_overdue')).toBe(true);
    expect(INBOX_TYPES.has('giveaway_won')).toBe(true);
  });
});

describe('notifier category filter (DB-free)', () => {
  let deliver;
  let loadSettings;
  let writeInbox;

  beforeEach(() => {
    clearSentNotifications();
    deliver = vi.fn(async () => ({ delivered: true, messageId: 'm1' }));
    loadSettings = vi.fn(async () => ({}));
    writeInbox = vi.fn(async () => {});
    setNotifier({ notify: deliver });
    setNotifierSettingsLoader(loadSettings);
    setNotifierInboxWriter(writeInbox);
  });

  afterEach(() => {
    setNotifier(null);
    setNotifierSettingsLoader(null);
    setNotifierInboxWriter(null);
    clearSentNotifications();
  });

  it('delivers enabled categories without touching the inbox', async () => {
    const res = await notify('loan_overdue', { userId: '10', loan: { outstanding: '500' }, graceDays: 3 });
    expect(res).toEqual({ delivered: true, messageId: 'm1' });
    expect(loadSettings).toHaveBeenCalledWith('10');
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(writeInbox).not.toHaveBeenCalled();
    expect(sentNotifications()).toHaveLength(1);
  });

  it('skips DM for muted INBOX_TYPES categories but still records them in inbox', async () => {
    loadSettings.mockResolvedValue({ notifications: { banking: false, rewards: false } });

    const loanRes = await notify('loan_overdue', {
      userId: '11',
      loan: { outstanding: '500' },
      graceDays: 3,
    });
    const prizeRes = await notify('giveaway_won', {
      userId: '11',
      title: 'Daily',
      coins: '1000',
      item: null,
    });

    expect(loanRes).toEqual({ delivered: false, reason: 'opted-out' });
    expect(prizeRes).toEqual({ delivered: false, reason: 'opted-out' });
    expect(deliver).not.toHaveBeenCalled();
    expect(sentNotifications()).toHaveLength(0);
    expect(writeInbox).toHaveBeenCalledTimes(2);
    expect(writeInbox.mock.calls.map(([type]) => type)).toEqual(['loan_overdue', 'giveaway_won']);
  });

  it('skips both DM and inbox for muted non-inbox reminders', async () => {
    loadSettings.mockResolvedValue({ notifications: { reminderDaily: false, reminderEnergy: true } });

    const dailyRes = await notify('reminder', { userId: '12', kind: 'daily' });
    const energyRes = await notify('reminder', { userId: '12', kind: 'energy' });

    expect(dailyRes).toEqual({ delivered: false, reason: 'opted-out' });
    expect(energyRes).toEqual({ delivered: true, messageId: 'm1' });
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver).toHaveBeenCalledWith('reminder', { userId: '12', kind: 'energy' });
    expect(writeInbox).not.toHaveBeenCalled();
  });

  it('honors legacy dmTransfers: false and still writes transfer_received to inbox', async () => {
    const res = await notify('transfer_received', {
      userId: '13',
      senderId: '2',
      amount: 500n,
      _settings: { dmTransfers: false },
    });
    expect(res).toEqual({ delivered: false, reason: 'opted-out' });
    expect(loadSettings).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
    expect(writeInbox).toHaveBeenCalledTimes(1);
    expect(writeInbox).toHaveBeenCalledWith('transfer_received', {
      userId: '13',
      senderId: '2',
      amount: 500n,
    });
  });

  it('always delivers moderation DMs even when all notification categories are muted', async () => {
    loadSettings.mockResolvedValue({ notifications: NOTIFICATION_PRESETS.none });

    for (const type of ALWAYS_ON_TYPES) {
      const res = await notify(type, { userId: '14' });
      expect(res.delivered).toBe(true);
    }
    expect(loadSettings).not.toHaveBeenCalled();
    expect(deliver).toHaveBeenCalledTimes(ALWAYS_ON_TYPES.size);
    expect(writeInbox).not.toHaveBeenCalled();
  });

  it('never filters channel notifications', async () => {
    loadSettings.mockResolvedValue({ notifications: NOTIFICATION_PRESETS.none });
    const res = await notify('staff.alert', { channelId: '999', title: 'Alert', body: 'Hello' });
    expect(res.delivered).toBe(true);
    expect(loadSettings).not.toHaveBeenCalled();
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it('strips inline _settings before delivering', async () => {
    const res = await notify('transfer_received', {
      userId: '15',
      amount: 100n,
      _settings: { dmTransfers: true },
    });
    expect(res.delivered).toBe(true);
    expect(loadSettings).not.toHaveBeenCalled();
    expect(deliver).toHaveBeenCalledWith('transfer_received', { userId: '15', amount: 100n });
  });
});
