import { setting } from '@mintora/core';
import { SUPPORT_CHANNELS, SUPPORT_ROLES } from '@mintora/core/content/support.js';
import { isSupportGuild, supportChannel, supportLocale, supportRole } from '@mintora/core/support/config.js';
import {
  createGiveaway,
  endGiveaway,
  getGiveaway,
  rerollGiveaway,
  setGiveawayMessage,
} from '@mintora/core/support/giveaways.js';
import {
  endLiveEvent,
  runningLiveEvent,
  setEventMessage,
  startLiveEvent,
} from '@mintora/core/support/live-events.js';
import { alert, card, formatter, giveawayView, liveEventView, view } from '@mintora/discord-ui';
import { translator } from '@mintora/i18n';
import { setupAutoMod, setupSupportGuild } from './setup.js';

const supportI18n = () => ({ t: translator(supportLocale()), f: formatter(supportLocale()) });

/** `/admin support …` — runs in the support server only. */
export async function handleSupportAdmin(ctx, sub) {
  const { t } = ctx;
  if (!isSupportGuild(ctx.guildId))
    return ctx.reply(view(alert('warning', t('support:errors.wrong_guild')), { ephemeral: true }));
  await ctx.defer({ ephemeral: true });
  switch (sub) {
    case 'setup': {
      const report = await setupSupportGuild(ctx.guild, { actorId: ctx.userId });
      return ctx.reply(
        view(
          card({
            accent: 'success',
            icon: '🏗️',
            title: t('support:admin.setup_done'),
            body: [
              t('support:admin.setup_counts', {
                created: report.created.length,
                reused: report.reused.length,
              }),
              report.created.length ? `-# ${report.created.slice(0, 40).join(', ')}` : null,
            ],
          }),
          { ephemeral: true },
        ),
      );
    }
    case 'automod': {
      const results = await setupAutoMod(ctx.guild);
      const lines = results.map(
        (entry) =>
          `${entry.ok ? '✅' : '⚠️'} ${t(`support:automod.${entry.key}`)}${entry.error ? ` — ${entry.error}` : ''}`,
      );
      return ctx.reply(
        view(alert('success', t('support:admin.automod_done'), lines.join('\n')), { ephemeral: true }),
      );
    }
    default: {
      const layout = setting('support');
      const missingChannels = SUPPORT_CHANNELS.filter((channel) => !layout.channels?.[channel.key]).map(
        (channel) => channel.key,
      );
      const missingRoles = SUPPORT_ROLES.filter((role) => !layout.roles?.[role.key]).map((role) => role.key);
      return ctx.reply(
        view(
          card({
            accent: missingChannels.length || missingRoles.length ? 'warning' : 'success',
            icon: '🛟',
            title: t('support:admin.status_title'),
            body: [
              t('support:admin.status_counts', {
                channels: SUPPORT_CHANNELS.length - missingChannels.length,
                totalChannels: SUPPORT_CHANNELS.length,
                roles: SUPPORT_ROLES.length - missingRoles.length,
                totalRoles: SUPPORT_ROLES.length,
              }),
              missingChannels.length ? `-# #${missingChannels.join(', #')}` : null,
              missingRoles.length ? `-# @${missingRoles.join(', @')}` : null,
            ],
          }),
          { ephemeral: true },
        ),
      );
    }
  }
}

/* ───────────── live events & giveaways started by staff ───────────── */

async function supportPost(ctx, channelKey, payload) {
  const channelId = supportChannel(channelKey);
  const channel = channelId ? await ctx.guild.channels.fetch(channelId).catch(() => null) : null;
  if (!channel) throw new Error(`support channel ${channelKey} is not set up`);
  return channel.send(payload);
}

export async function handleEventAdmin(ctx, sub) {
  const { t } = ctx;
  if (!isSupportGuild(ctx.guildId))
    return ctx.reply(view(alert('warning', t('support:errors.wrong_guild')), { ephemeral: true }));
  await ctx.defer({ ephemeral: true });
  const i18n = supportI18n();
  if (sub === 'end') {
    const running = await runningLiveEvent(ctx.guildId);
    if (!running)
      return ctx.reply(view(alert('info', t('support:events.none_running')), { ephemeral: true }));
    const { event } = await endLiveEvent({ eventId: running.id });
    if (event.messageId) {
      const channel = await ctx.guild.channels.fetch(event.channelId).catch(() => null);
      await channel?.messages.edit(event.messageId, liveEventView(i18n, event)).catch(() => {});
    }
    return ctx.reply(view(alert('success', t('support:events.ended_manual')), { ephemeral: true }));
  }
  const event = await startLiveEvent({
    type: ctx.str('type', true),
    guildId: ctx.guildId,
    channelId: supportChannel('events'),
    locale: supportLocale(),
  });
  const message = await supportPost(
    ctx,
    'events',
    liveEventView(i18n, event, { ping: supportRole('ping_events') }),
  );
  await setEventMessage(event.id, message.id);
  return ctx.reply(
    view(alert('success', t('support:events.started', { type: t(`events:types.${event.type}`) })), {
      ephemeral: true,
    }),
  );
}

export async function handleGiveawayAdmin(ctx, sub) {
  const { t } = ctx;
  if (!isSupportGuild(ctx.guildId))
    return ctx.reply(view(alert('warning', t('support:errors.wrong_guild')), { ephemeral: true }));
  await ctx.defer({ ephemeral: true });
  const i18n = supportI18n();
  const refresh = async (giveaway) => {
    if (!giveaway.messageId) return;
    const channel = await ctx.guild.channels.fetch(giveaway.channelId).catch(() => null);
    await channel?.messages.edit(giveaway.messageId, giveawayView(i18n, giveaway)).catch(() => {});
  };
  if (sub === 'start') {
    const giveaway = await createGiveaway({
      guildId: ctx.guildId,
      channelId: supportChannel('giveaways'),
      title: ctx.str('title', true),
      prize: { coins: ctx.int('coins', true) },
      winners: ctx.int('winners') ?? 1,
      durationMs: (ctx.num('hours') ?? 24) * 3_600_000,
      requirements: { minLevel: ctx.int('level') ?? 1, minAccountDays: 7 },
      hostId: ctx.userId,
    });
    const message = await supportPost(
      ctx,
      'giveaways',
      giveawayView(i18n, giveaway, { ping: supportRole('ping_giveaways') }),
    );
    await setGiveawayMessage(giveaway.id, message.id);
    return ctx.reply(
      view(alert('success', t('support:giveaways.started', { id: giveaway.id })), { ephemeral: true }),
    );
  }
  const id = ctx.int('id', true);
  if (sub === 'end') {
    const { giveaway, winners } = await endGiveaway({ giveawayId: id });
    await refresh(giveaway);
    return ctx.reply(
      view(alert('success', t('support:giveaways.ended_manual', { count: winners.length })), {
        ephemeral: true,
      }),
    );
  }
  const { winners } = await rerollGiveaway({ giveawayId: id, count: ctx.int('winners') ?? 1 });
  await refresh(await getGiveaway(id));
  return ctx.reply(
    view(
      alert(
        'success',
        t('support:giveaways.rerolled', {
          users: winners.map((entry) => `<@${entry.userId}>`).join(', ') || '—',
        }),
      ),
      { ephemeral: true },
    ),
  );
}
