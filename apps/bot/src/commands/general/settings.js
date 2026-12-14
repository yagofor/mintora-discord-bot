import { AppError, users, votes } from '@mintora/core';
import { button, card, select, view } from '@mintora/discord-ui';
import { LOCALE_META, SUPPORTED_LOCALES, translator } from '@mintora/i18n';
import { defineCommand } from '../../framework/define.js';

const PASSIVE_COOLDOWN = 24 * 3_600_000;
const TOGGLES = ['dmTransfers', 'reminders', 'voteReminders', 'hideLeaderboard'];

export async function settingsView(ctx) {
  const user = await users.getUser(ctx.userId);
  const t = translator(user.locale || ctx.locale);
  ctx.t = t;
  const s = user.settings ?? {};
  const on = (value) => (value ? `🟢 ${t('common:on')}` : `⚫ ${t('common:off')}`);
  const effective = (key, fallback) => (s[key] === undefined ? fallback : s[key]);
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
          `🔔 **${t('settings:dm_transfers')}** · ${on(effective('dmTransfers', true))}`,
          `⏰ **${t('settings:reminders')}** · ${on(effective('reminders', false))}`,
          `🗳️ **${t('settings:vote_reminders')}** · ${on(effective('voteReminders', false))}`,
          `🙈 **${t('settings:hide_leaderboard')}** · ${on(effective('hideLeaderboard', false))}`,
          `🛡️ **${t('settings:passive')}** · ${on(user.passive)}`,
        ].join('\n'),
        `-# ${t('settings:passive_hint')}${passiveLocked ? ` · ${t('settings:passive_locked', { when: ctx.f.rel(new Date(user.passiveChangedAt.getTime() + PASSIVE_COOLDOWN)) })}` : ''}`,
      ],
      rows: [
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
            id: ctx.id('toggle', 'dmTransfers'),
            label: t('settings:dm_transfers'),
            emoji: '🔔',
            style: effective('dmTransfers', true) ? 'success' : 'secondary',
          }),
          button({
            id: ctx.id('toggle', 'reminders'),
            label: t('settings:reminders'),
            emoji: '⏰',
            style: effective('reminders', false) ? 'success' : 'secondary',
          }),
          button({
            id: ctx.id('toggle', 'voteReminders'),
            label: t('settings:vote_reminders'),
            emoji: '🗳️',
            style: effective('voteReminders', false) ? 'success' : 'secondary',
          }),
          button({
            id: ctx.id('toggle', 'hideLeaderboard'),
            label: t('settings:hide_leaderboard'),
            emoji: '🙈',
            style: effective('hideLeaderboard', false) ? 'success' : 'secondary',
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
    async lang(ctx) {
      const value = ctx.values[0];
      await users.updateUser(null, ctx.userId, { locale: value === 'auto' ? null : value });
      return ctx.update(await settingsView(ctx));
    },
    async toggle(ctx) {
      const key = ctx.args[0];
      if (!TOGGLES.includes(key)) return null;
      const user = await users.getUser(ctx.userId);
      const defaults = { dmTransfers: true, reminders: false, voteReminders: false, hideLeaderboard: false };
      const current = user.settings?.[key] ?? defaults[key];
      // vote reminders also schedule (or cancel) the next reminder DM
      if (key === 'voteReminders') await votes.setVoteReminders(ctx.userId, !current);
      else await users.mergeUserJson(null, ctx.userId, 'settings', { [key]: !current });
      return ctx.update(await settingsView(ctx));
    },
    async passive(ctx) {
      const user = await users.getUser(ctx.userId);
      if (user.passiveChangedAt && Date.now() - user.passiveChangedAt.getTime() < PASSIVE_COOLDOWN) {
        throw new AppError('settings:passive_locked', {
          when: new Date(user.passiveChangedAt.getTime() + PASSIVE_COOLDOWN),
        });
      }
      await users.updateUser(null, ctx.userId, { passive: !user.passive, passiveChangedAt: new Date() });
      return ctx.update(await settingsView(ctx));
    },
  },
});
