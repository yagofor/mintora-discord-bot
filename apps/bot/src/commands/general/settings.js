import { AppError, notifications, users, votes } from '@mintora/core';
import { cancelReminder } from '@mintora/core/progression/reminders.js';
import { button, card, select, tabsRow, view } from '@mintora/discord-ui';
import { LOCALE_META, SUPPORTED_LOCALES, translator } from '@mintora/i18n';
import { defineCommand } from '../../framework/define.js';

const PASSIVE_COOLDOWN = 24 * 3_600_000;
const LEGACY_TOGGLES = ['dmTransfers', 'reminders', 'voteReminders', 'hideLeaderboard'];

const CATEGORY_ICONS = Object.freeze({
  transfers: '💸',
  banking: '🏦',
  crime: '🦹',
  markets: '🏪',
  rewards: '🎁',
  reminderDaily: '📅',
  reminderEnergy: '⚡',
  reminderVote: '🗳️',
});

async function applyNotificationPrefs(userId, patch) {
  const user = await users.getUser(userId);
  const before = notifications.resolveNotificationPrefs(user.settings);
  const settingsPatch = notifications.buildNotificationSettingsPatch(user.settings, patch);
  const after = settingsPatch.notifications;
  await users.mergeUserJson(null, userId, 'settings', settingsPatch);
  if (before.reminderDaily && !after.reminderDaily) await cancelReminder(null, userId, 'daily');
  if (before.reminderEnergy && !after.reminderEnergy) await cancelReminder(null, userId, 'energy');
  if (before.reminderVote !== after.reminderVote) await votes.setVoteReminders(userId, after.reminderVote);
}

export async function settingsView(ctx, tab = 'general') {
  const activeTab = tab === 'notifications' ? 'notifications' : 'general';
  const user = await users.getUser(ctx.userId);
  const t = translator(user.locale || ctx.locale);
  ctx.t = t;
  const s = user.settings ?? {};
  const prefs = notifications.resolveNotificationPrefs(s);
  const on = (value) => (value ? `🟢 ${t('common:on')}` : `⚫ ${t('common:off')}`);
  const tabs = tabsRow(
    [
      { key: 'general', label: t('settings:tabs.general'), emoji: '⚙️' },
      { key: 'notifications', label: t('settings:tabs.notifications'), emoji: '🔔' },
    ],
    activeTab,
    (key) => ctx.id('tab', key),
  );

  if (activeTab === 'notifications') {
    const lineFor = (key) =>
      `${CATEGORY_ICONS[key]} **${t(`settings:notifications.categories.${key}`)}** · ${on(prefs[key])}`;
    return view(
      card({
        accent: 'neutral',
        icon: '🔔',
        title: `${t('settings:title')} · ${t('settings:tabs.notifications')}`,
        subtitle: t('settings:subtitle'),
        body: [
          [
            `**${t('settings:notifications.events_heading')}**`,
            ...notifications.EVENT_CATEGORIES.map(lineFor),
          ].join('\n'),
          '---',
          [
            `**${t('settings:notifications.reminders_heading')}**`,
            ...notifications.REMINDER_CATEGORIES.map(lineFor),
          ].join('\n'),
          `-# ${t('settings:notifications.moderation_note')}`,
        ],
        rows: [
          tabs,
          [
            select({
              id: ctx.id('notifs'),
              placeholder: t('settings:notifications.placeholder'),
              min: 0,
              max: notifications.NOTIFICATION_CATEGORIES.length,
              options: notifications.NOTIFICATION_CATEGORIES.map((key) => ({
                label: t(`settings:notifications.categories.${key}`),
                description: t(`settings:notifications.desc.${key}`),
                value: key,
                emoji: CATEGORY_ICONS[key],
                default: prefs[key],
              })),
            }),
          ],
          [
            button({
              id: ctx.id('preset', 'all'),
              label: t('settings:notifications.presets.all'),
              emoji: '✅',
              style: 'success',
            }),
            button({
              id: ctx.id('preset', 'essential'),
              label: t('settings:notifications.presets.essential'),
              emoji: '🛡️',
              style: 'secondary',
            }),
            button({
              id: ctx.id('preset', 'none'),
              label: t('settings:notifications.presets.none'),
              emoji: '🔇',
              style: 'secondary',
            }),
          ],
        ],
      }),
      { ephemeral: true },
    );
  }

  const hideLeaderboard = s.hideLeaderboard === true;
  const enabledCount = notifications.NOTIFICATION_CATEGORIES.filter((key) => prefs[key]).length;
  const passiveLocked =
    user.passiveChangedAt && Date.now() - user.passiveChangedAt.getTime() < PASSIVE_COOLDOWN;
  const language = user.locale
    ? `${LOCALE_META[user.locale].flag} ${LOCALE_META[user.locale].native}`
    : t('settings:auto');
  return view(
    card({
      accent: 'neutral',
      icon: '⚙️',
      title: t('settings:title'),
      subtitle: t('settings:subtitle'),
      body: [
        [
          `🌐 **${t('settings:language')}** · ${language}`,
          `🔔 **${t('settings:tabs.notifications')}** · ${t('settings:notifications_summary', {
            enabled: enabledCount,
            total: notifications.NOTIFICATION_CATEGORIES.length,
          })}`,
          `🙈 **${t('settings:hide_leaderboard')}** · ${on(hideLeaderboard)}`,
          `🛡️ **${t('settings:passive')}** · ${on(user.passive)}`,
        ].join('\n'),
        `-# ${t('settings:passive_hint')}${passiveLocked ? ` · ${t('settings:passive_locked', { when: ctx.f.rel(new Date(user.passiveChangedAt.getTime() + PASSIVE_COOLDOWN)) })}` : ''}`,
      ],
      rows: [
        tabs,
        [
          select({
            id: ctx.id('lang'),
            placeholder: t('settings:language_placeholder'),
            options: [
              { label: t('settings:auto'), value: 'auto', emoji: '🌐', default: !user.locale },
              ...SUPPORTED_LOCALES.map((locale) => ({
                label: LOCALE_META[locale].native,
                value: locale,
                emoji: LOCALE_META[locale].flag,
                default: user.locale === locale,
              })),
            ],
          }),
        ],
        [
          button({
            id: ctx.id('toggle', 'hideLeaderboard'),
            label: t('settings:hide_leaderboard'),
            emoji: '🙈',
            style: hideLeaderboard ? 'success' : 'secondary',
          }),
          button({
            id: ctx.id('passive'),
            label: t('settings:passive'),
            emoji: '🛡️',
            style: user.passive ? 'success' : 'danger',
            disabled: Boolean(passiveLocked),
          }),
        ],
      ],
    }),
    { ephemeral: true },
  );
}

export default defineCommand({
  name: 'settings',
  module: 'settings',
  guards: { economy: false },
  async run(ctx) {
    return ctx.reply(await settingsView(ctx));
  },
  components: {
    async tab(ctx) {
      return ctx.update(await settingsView(ctx, ctx.args[0]));
    },
    async lang(ctx) {
      const value = ctx.values[0];
      await users.updateUser(null, ctx.userId, { locale: value === 'auto' ? null : value });
      return ctx.update(await settingsView(ctx, 'general'));
    },
    async toggle(ctx) {
      const key = ctx.args[0];
      if (!LEGACY_TOGGLES.includes(key)) return null;
      const user = await users.getUser(ctx.userId);
      if (key === 'hideLeaderboard') {
        await users.mergeUserJson(null, ctx.userId, 'settings', {
          hideLeaderboard: user.settings?.hideLeaderboard !== true,
        });
      } else {
        const prefs = notifications.resolveNotificationPrefs(user.settings);
        if (key === 'dmTransfers') await applyNotificationPrefs(ctx.userId, { transfers: !prefs.transfers });
        else if (key === 'reminders') {
          const next = !(prefs.reminderDaily || prefs.reminderEnergy);
          await applyNotificationPrefs(ctx.userId, { reminderDaily: next, reminderEnergy: next });
        } else if (key === 'voteReminders') {
          await applyNotificationPrefs(ctx.userId, { reminderVote: !prefs.reminderVote });
        }
      }
      return ctx.update(await settingsView(ctx, 'general'));
    },
    async notifs(ctx) {
      const selected = new Set(ctx.values);
      const patch = Object.fromEntries(
        notifications.NOTIFICATION_CATEGORIES.map((key) => [key, selected.has(key)]),
      );
      await applyNotificationPrefs(ctx.userId, patch);
      return ctx.update(await settingsView(ctx, 'notifications'));
    },
    async preset(ctx) {
      const preset = notifications.NOTIFICATION_PRESETS[ctx.args[0]];
      if (!preset) return null;
      await applyNotificationPrefs(ctx.userId, preset);
      return ctx.update(await settingsView(ctx, 'notifications'));
    },
    async passive(ctx) {
      const user = await users.getUser(ctx.userId);
      if (user.passiveChangedAt && Date.now() - user.passiveChangedAt.getTime() < PASSIVE_COOLDOWN) {
        throw new AppError('settings:passive_locked', {
          when: new Date(user.passiveChangedAt.getTime() + PASSIVE_COOLDOWN),
        });
      }
      await users.updateUser(null, ctx.userId, { passive: !user.passive, passiveChangedAt: new Date() });
      return ctx.update(await settingsView(ctx, 'general'));
    },
  },
});
