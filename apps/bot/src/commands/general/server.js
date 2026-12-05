import { guilds } from '@mintora/core';
import { button, card, channelSelect, select, view } from '@mintora/discord-ui';
import { LOCALE_META, SUPPORTED_LOCALES } from '@mintora/i18n';
import { PermissionFlagsBits } from 'discord.js';
import { defineCommand } from '../../framework/define.js';
import { GuardError } from '../../framework/guards.js';

function requireManager(ctx) {
  if (!ctx.interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    throw new GuardError('errors:no_permission');
  }
}

async function serverView(ctx) {
  const { t } = ctx;
  const config = (await guilds.getGuildConfig(ctx.guildId)) ?? {};
  const disabled = config.disabledModules ?? [];
  return view(
    card({
      accent: 'support',
      icon: '🏠',
      title: t('settings:server.title'),
      subtitle: ctx.guild?.name,
      thumbnail: ctx.guild?.iconURL({ size: 128, extension: 'png' }) ?? undefined,
      body: [
        [
          `🌐 **${t('settings:server.language')}** · ${config.locale ? `${LOCALE_META[config.locale].flag} ${LOCALE_META[config.locale].native}` : t('settings:server.language_auto')}`,
          `🧩 **${t('settings:server.modules')}** · ${disabled.length ? disabled.map((key) => t(`settings:modules.${key}`)).join(', ') : t('settings:server.all_enabled')}`,
          `📣 **${t('settings:server.announcements')}** · ${config.announceChannelId ? `<#${config.announceChannelId}>` : t('common:none')}`,
          `🏆 **${t('settings:server.leaderboard')}** · ${config.leaderboardPublic === false ? t('common:off') : t('common:on')}`,
        ].join('\n'),
        `-# ${t('settings:server.hint')}`,
      ],
      rows: [
        [
          select({
            id: ctx.id('lang'),
            placeholder: t('settings:server.language'),
            options: [
              {
                label: t('settings:server.language_auto'),
                value: 'auto',
                emoji: '🌐',
                default: !config.locale,
              },
              ...SUPPORTED_LOCALES.map((locale) => ({
                label: LOCALE_META[locale].native,
                value: locale,
                emoji: LOCALE_META[locale].flag,
                default: config.locale === locale,
              })),
            ],
          }),
        ],
        [
          select({
            id: ctx.id('modules'),
            placeholder: t('settings:server.modules_placeholder'),
            min: 0,
            max: guilds.GUILD_MODULES.length,
            options: guilds.GUILD_MODULES.map((key) => ({
              label: t(`settings:modules.${key}`),
              value: key,
              default: disabled.includes(key),
            })),
          }),
        ],
        [
          channelSelect({
            id: ctx.id('channel'),
            placeholder: t('settings:server.announcements_placeholder'),
            defaults: config.announceChannelId ? [config.announceChannelId] : [],
          }),
        ],
        [
          button({
            id: ctx.id('lb'),
            label: t('settings:server.leaderboard'),
            emoji: '🏆',
            style: config.leaderboardPublic === false ? 'secondary' : 'success',
          }),
        ],
      ],
    }),
    { ephemeral: true },
  );
}

export default defineCommand({
  name: 'server',
  module: 'settings',
  guards: { economy: false, guildOnly: true },
  defaultMemberPermissions: String(PermissionFlagsBits.ManageGuild),
  contexts: [0],
  async run(ctx) {
    requireManager(ctx);
    await guilds.upsertGuild(ctx.guild);
    return ctx.reply(await serverView(ctx));
  },
  components: {
    async lang(ctx) {
      requireManager(ctx);
      const value = ctx.values[0];
      await guilds.updateGuildConfig(
        ctx.guildId,
        { locale: value === 'auto' ? null : value },
        { actorId: ctx.userId },
      );
      return ctx.update(await serverView(ctx));
    },
    async modules(ctx) {
      requireManager(ctx);
      await guilds.updateGuildConfig(ctx.guildId, { disabledModules: ctx.values }, { actorId: ctx.userId });
      return ctx.update(await serverView(ctx));
    },
    async channel(ctx) {
      requireManager(ctx);
      await guilds.updateGuildConfig(
        ctx.guildId,
        { announceChannelId: ctx.values[0] ?? null },
        { actorId: ctx.userId },
      );
      return ctx.update(await serverView(ctx));
    },
    async lb(ctx) {
      requireManager(ctx);
      const config = (await guilds.getGuildConfig(ctx.guildId)) ?? {};
      await guilds.updateGuildConfig(
        ctx.guildId,
        { leaderboardPublic: config.leaderboardPublic === false },
        { actorId: ctx.userId },
      );
      return ctx.update(await serverView(ctx));
    },
  },
});
