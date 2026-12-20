import { inspectPayload } from '@mintora/discord-ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeContext } from './fake-context.js';

const store = { user: null };
const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  updateUser: vi.fn(),
  mergeUserJson: vi.fn(),
  setVoteReminders: vi.fn(),
  cancelReminder: vi.fn(),
}));

vi.mock('@mintora/core', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    users: {
      ...actual.users,
      getUser: mocks.getUser,
      updateUser: mocks.updateUser,
      mergeUserJson: mocks.mergeUserJson,
    },
    votes: {
      ...actual.votes,
      setVoteReminders: mocks.setVoteReminders,
    },
  };
});

vi.mock('@mintora/core/progression/reminders.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    cancelReminder: mocks.cancelReminder,
  };
});

const { default: settingsCommand, settingsView } = await import('../src/commands/general/settings.js');

const expectValid = (payload) => {
  const report = inspectPayload(payload);
  expect(report.problems).toEqual([]);
  return report;
};

describe('settings screen and notification tab (DB-free)', () => {
  beforeEach(() => {
    store.user = {
      id: '42',
      username: 'tester',
      locale: null,
      passive: false,
      passiveChangedAt: null,
      settings: {},
    };
    mocks.getUser.mockImplementation(async () => store.user);
    mocks.updateUser.mockImplementation(async (_exec, _id, patch) => {
      store.user = { ...store.user, ...patch };
      return store.user;
    });
    mocks.mergeUserJson.mockImplementation(async (_exec, _id, column, patch) => {
      store.user = { ...store.user, [column]: { ...(store.user[column] ?? {}), ...patch } };
      return store.user;
    });
    mocks.setVoteReminders.mockClear();
    mocks.cancelReminder.mockClear();
  });

  it.each(['en', 'tr'])('renders both general and notifications tabs validly (%s)', async (locale) => {
    const ctx = fakeContext(store.user, { locale, prefix: 'settings' });
    const general = expectValid(await settingsView(ctx));
    const generalJson = JSON.stringify(general.json);
    expect(generalJson).not.toMatch(/"content":"[^"]*\bsettings[:.][a-z_]+/);
    expect(generalJson).toContain('5/8');

    const notifs = expectValid(await settingsView(ctx, 'notifications'));
    const notifsJson = JSON.stringify(notifs.json);
    expect(notifsJson).not.toMatch(/"content":"[^"]*\bsettings[:.][a-z_]+/);
    expect(notifsJson).toContain('settings:notifs:');
    expect(notifsJson).toContain('settings:preset:42:essential');
  });

  it('updates notifications, syncs legacy keys, and updates reminders via multi-select', async () => {
    store.user.settings = { reminders: true, voteReminders: false };
    const ctx = fakeContext(store.user, {
      locale: 'tr',
      prefix: 'settings',
      values: ['banking', 'crime', 'reminderVote'],
    });

    await settingsCommand.components.notifs(ctx);

    expect(store.user.settings.notifications).toEqual({
      transfers: false,
      banking: true,
      crime: true,
      markets: false,
      rewards: false,
      reminderDaily: false,
      reminderEnergy: false,
      reminderVote: true,
    });
    expect(store.user.settings.dmTransfers).toBe(false);
    expect(store.user.settings.reminders).toBe(false);
    expect(store.user.settings.voteReminders).toBe(true);
    expect(mocks.cancelReminder).toHaveBeenCalledWith(null, '42', 'daily');
    expect(mocks.cancelReminder).toHaveBeenCalledWith(null, '42', 'energy');
    expect(mocks.setVoteReminders).toHaveBeenCalledWith('42', true);
    expect(ctx.sent).toHaveLength(1);
    expectValid(ctx.sent[0].payload);
  });

  it('applies presets cleanly and keeps legacy toggles working', async () => {
    const tabCtx = fakeContext(store.user, { locale: 'tr', prefix: 'settings' });
    tabCtx.parsed = { args: ['notifications'] };
    await settingsCommand.components.tab(tabCtx);
    expectValid(tabCtx.sent[0].payload);

    const presetCtx = fakeContext(store.user, { locale: 'en', prefix: 'settings' });
    presetCtx.parsed = { args: ['essential'] };
    await settingsCommand.components.preset(presetCtx);
    expect(store.user.settings.notifications).toEqual({
      transfers: false,
      banking: true,
      crime: true,
      markets: false,
      rewards: false,
      reminderDaily: false,
      reminderEnergy: false,
      reminderVote: false,
    });
    expect(store.user.settings.dmTransfers).toBe(false);
    expectValid(presetCtx.sent[0].payload);

    const toggleCtx = fakeContext(store.user, { locale: 'en', prefix: 'settings' });
    toggleCtx.parsed = { args: ['hideLeaderboard'] };
    await settingsCommand.components.toggle(toggleCtx);
    expect(store.user.settings.hideLeaderboard).toBe(true);
    expectValid(toggleCtx.sent[0].payload);

    const legacyDmCtx = fakeContext(store.user, { locale: 'en', prefix: 'settings' });
    legacyDmCtx.parsed = { args: ['dmTransfers'] };
    await settingsCommand.components.toggle(legacyDmCtx);
    expect(store.user.settings.dmTransfers).toBe(true);
    expect(store.user.settings.notifications.transfers).toBe(true);
  });
});
