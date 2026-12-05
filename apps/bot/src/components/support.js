import { createLogger, news, staff, users, ValidationError } from '@mintora/core';
import {
  LANGUAGE_LOUNGES,
  LOCALE_ROLES,
  SUPPORT_ROLES,
  TICKET_CATEGORIES,
} from '@mintora/core/content/support.js';
import { releaseNotes } from '@mintora/core/support/changelog.js';
import { isSupportGuild, supportChannel, supportLocale, supportRole } from '@mintora/core/support/config.js';
import { getGiveaway } from '@mintora/core/support/giveaways.js';
import { getLiveEvent } from '@mintora/core/support/live-events.js';
import { assertCanVerify, claimJoinBonus } from '@mintora/core/support/members.js';
import {
  assertCanOpen,
  claimTicket,
  closeTicket,
  getTicket,
  openTicket,
  rateTicket,
} from '@mintora/core/support/tickets.js';
import {
  alert,
  button,
  card,
  changelogCard,
  cid,
  formatter,
  giveawayView,
  liveEventView,
  modal,
  newsArticleView,
  translateSelect,
  view,
} from '@mintora/discord-ui';
import { fromDiscordLocale, normalizeLocale, translator } from '@mintora/i18n';
import { AttachmentBuilder, ChannelType, ThreadAutoArchiveDuration } from 'discord.js';
import { defineComponents } from '../framework/define.js';
import { PANELS } from '../support/panels.js';

const log = createLogger('support');
const ephemeral = (kind, text) => view(alert(kind, text), { ephemeral: true });

function assertSupportGuild(ctx) {
  if (!isSupportGuild(ctx.guildId)) throw new ValidationError('support:errors.wrong_guild');
}

async function isStaffMember(ctx) {
  const role = supportRole('staff');
  return (role && ctx.interaction.member?.roles?.cache?.has(role)) || (await staff.isStaff(ctx.userId));
}

/** Ticket card posted in the private thread (support-server language). */
export function ticketCard(ticket, { details, staffRole } = {}) {
  const t = translator(supportLocale());
  const category = TICKET_CATEGORIES.find((entry) => entry.key === ticket.category);
  const status = ticket.status === 'closed' ? '🔒' : ticket.claimedBy ? '🙋' : '🟢';
  return view(
    card({
      accent: ticket.status === 'closed' ? 'neutral' : 'support',
      icon: category?.emoji ?? '🎫',
      title: t('support:tickets.card_title', {
        id: ticket.id,
        category: t(`support:tickets.categories.${ticket.category}`),
      }),
      body: [
        {
          fields: [
            [t('support:tickets.opened_by'), `<@${ticket.userId}>`],
            [t('support:tickets.subject'), ticket.subject || '—'],
            details
              ? [t('support:tickets.details'), `> ${details.slice(0, 1500).replace(/\n/g, '\n> ')}`]
              : null,
            [
              t('support:tickets.status'),
              `${status} ${t(`support:tickets.statuses.${ticket.status}`)}${ticket.claimedBy ? ` · <@${ticket.claimedBy}>` : ''}`,
            ],
            ticket.closeReason ? [t('support:tickets.reason'), ticket.closeReason] : null,
          ],
        },
        ticket.status !== 'closed' && staffRole ? `-# <@&${staffRole}>` : null,
      ],
      rows:
        ticket.status === 'closed'
          ? []
          : [
              [
                button({
                  id: cid('support', 'tclaim', '0', ticket.id),
                  label: t('support:tickets.claim'),
                  emoji: '🙋',
                  style: 'primary',
                  disabled: Boolean(ticket.claimedBy),
                }),
                button({
                  id: cid('support', 'tclose', '0', ticket.id),
                  label: t('support:tickets.close'),
                  emoji: '🔒',
                  style: 'danger',
                }),
                button({
                  id: cid('support', 'ttranscript', '0', ticket.id),
                  label: t('support:tickets.transcript'),
                  emoji: '📄',
                }),
              ],
            ],
    }),
    {
      mentions: {
        users: [ticket.userId],
        roles: staffRole && ticket.status === 'open' && !ticket.claimedBy ? [staffRole] : [],
      },
    },
  );
}

/** Plain-text transcript of a ticket thread (message text needs the Message Content intent). */
export async function buildTranscript(thread, ticket) {
  const lines = [`Ticket #${ticket.id} · ${ticket.category} · opened by ${ticket.userId}`, ''];
  let before;
  const collected = [];
  for (let page = 0; page < 5; page++) {
    const batch = await thread.messages.fetch({ limit: 100, before }).catch(() => null);
    if (!batch?.size) break;
    collected.push(...batch.values());
    before = batch.last().id;
  }
  for (const message of collected.reverse()) {
    const text = message.content || (message.author.bot ? '[bot card]' : '[message content unavailable]');
    lines.push(
      `[${message.createdAt.toISOString()}] ${message.author.tag ?? message.author.username}: ${text}`,
    );
  }
  return new AttachmentBuilder(Buffer.from(lines.join('\n'), 'utf8'), { name: `ticket-${ticket.id}.txt` });
}

function ratingPrompt(ticket, t) {
  return view(
    card({
      accent: 'support',
      icon: '⭐',
      title: t('support:tickets.rate_title', { id: ticket.id }),
      body: [t('support:tickets.rate_body')],
      rows: [
        [1, 2, 3, 4, 5].map((stars) =>
          button({
            id: cid('support', 'rate', ticket.userId, ticket.id, stars),
            label: '⭐'.repeat(stars),
            style: stars >= 4 ? 'success' : 'secondary',
          }),
        ),
      ],
    }),
  );
}

async function setGroupRoles(ctx, group) {
  assertSupportGuild(ctx);
  const member = ctx.interaction.member;
  const chosen = new Set(ctx.values);
  const added = [];
  for (const role of SUPPORT_ROLES.filter((entry) => entry.selfAssign === group)) {
    const id = supportRole(role.key);
    if (!id) continue;
    const has = member.roles.cache.has(id);
    if (chosen.has(role.key) && !has) {
      await member.roles.add(id, 'self-assign');
      added.push(role.key);
    } else if (!chosen.has(role.key) && has) await member.roles.remove(id, 'self-assign');
  }
  const names = [...chosen].map((key) => ctx.t(`support:template.roles.${key}`)).join(', ');
  return ctx.reply(
    ephemeral(
      'success',
      chosen.size ? ctx.t('support:roles.updated', { roles: names }) : ctx.t('support:roles.cleared'),
    ),
  );
}

export default defineComponents({
  prefix: 'support',
  module: 'support',
  guards: { economy: false, allowWhenBanned: true },
  components: {
    async verify(ctx) {
      assertSupportGuild(ctx);
      const role = supportRole('verified');
      if (!role) throw new ValidationError('support:errors.not_set_up');
      if (ctx.interaction.member.roles.cache.has(role))
        return ctx.reply(ephemeral('info', ctx.t('support:verify.already')));
      assertCanVerify(ctx.user);
      await ctx.interaction.member.roles.add(role, 'verified');
      const bonus = await claimJoinBonus(ctx.userId).catch(() => 0n);
      const lines = [ctx.t('support:verify.done')];
      if (bonus > 0n) lines.push(`🎁 ${ctx.t('support:verify.bonus', { amount: ctx.f.money(bonus) })}`);
      // global server: unlock the lounge of the member's Discord language right away
      const languageRole = LOCALE_ROLES[fromDiscordLocale(ctx.interaction.locale)];
      const languageRoleId = languageRole ? supportRole(languageRole) : null;
      if (languageRoleId) {
        await ctx.interaction.member.roles
          .add(languageRoleId, 'language from Discord client')
          .catch(() => {});
        const lounge = LANGUAGE_LOUNGES.find((entry) => entry.role === languageRole);
        const loungeId = lounge ? supportChannel(lounge.key) : null;
        if (loungeId) lines.push(`🌍 ${ctx.t('support:verify.lounge', { channel: `<#${loungeId}>` })}`);
      }
      return ctx.reply(ephemeral('success', lines.join('\n')));
    },
    /** Re-renders a public panel or news post privately in the chosen language. */
    async xlate(ctx) {
      const [target, id] = ctx.args;
      const locale = normalizeLocale(ctx.values[0]);
      const t = translator(locale);
      if (target === 'news') {
        const item = await news.getNews(null, id);
        if (!item) throw new ValidationError('support:errors.not_found');
        const i18n = { t, f: formatter(locale) };
        return ctx.reply(
          newsArticleView(i18n, item, { rows: [[translateSelect(t, 'news', item.id)]], ephemeral: true }),
        );
      }
      if (target === 'changelog') {
        const i18n = { t, f: formatter(locale) };
        return ctx.reply(changelogCard(i18n, id, releaseNotes(id, locale), { ephemeral: true }));
      }
      if (target === 'event' || target === 'giveaway') {
        const i18n = { t, f: formatter(locale) };
        const record = target === 'event' ? await getLiveEvent(id) : await getGiveaway(id);
        if (!record) throw new ValidationError('support:errors.not_found');
        return ctx.reply(
          target === 'event'
            ? liveEventView(i18n, record, { ephemeral: true })
            : giveawayView(i18n, record, { ephemeral: true }),
        );
      }
      const render = PANELS[target];
      if (!render) throw new ValidationError('support:errors.not_found');
      return ctx.reply(render({ t, ephemeral: true }));
    },
    async pings(ctx) {
      return setGroupRoles(ctx, 'ping');
    },
    async langs(ctx) {
      return setGroupRoles(ctx, 'language');
    },
    async ticket(ctx) {
      assertSupportGuild(ctx);
      await assertCanOpen(ctx.userId);
      const category = ctx.values[0];
      return ctx.showModal(
        modal({
          id: ctx.id('ticketm', category),
          title: ctx.t(`support:tickets.categories.${category}`),
          fields: [
            {
              id: 'subject',
              label: ctx.t('support:tickets.subject'),
              max: 100,
              placeholder: ctx.t('support:tickets.subject_placeholder'),
            },
            {
              id: 'details',
              label: ctx.t('support:tickets.details'),
              style: 'paragraph',
              max: 1500,
              min: 10,
            },
          ],
        }),
      );
    },
    async tclaim(ctx) {
      if (!(await isStaffMember(ctx))) throw new ValidationError('common:staff_only');
      const ticket = await claimTicket({ ticketId: ctx.args[0], staffId: ctx.userId });
      return ctx.update(ticketCard(ticket, { staffRole: supportRole('staff') }));
    },
    async tclose(ctx) {
      const ticket = await getTicket(ctx.args[0]);
      if (!ticket) throw new ValidationError('support:tickets.errors.not_found');
      if (ticket.userId !== ctx.userId && !(await isStaffMember(ctx)))
        throw new ValidationError('common:staff_only');
      return ctx.showModal(
        modal({
          id: ctx.id('tclosem', ticket.id),
          title: ctx.t('support:tickets.close'),
          fields: [{ id: 'reason', label: ctx.t('support:tickets.reason'), required: false, max: 300 }],
        }),
      );
    },
    async ttranscript(ctx) {
      if (!(await isStaffMember(ctx))) throw new ValidationError('common:staff_only');
      const ticket = await getTicket(ctx.args[0]);
      const file = await buildTranscript(ctx.interaction.channel, ticket);
      return ctx.reply({ ...ephemeral('info', ctx.t('support:tickets.transcript_ready')), files: [file] });
    },
    async rate(ctx) {
      const [ticketId, stars] = ctx.args;
      await rateTicket({ ticketId, userId: ctx.userId, rating: Number(stars) });
      return ctx.update(
        view(alert('success', ctx.t('support:tickets.rated', { stars: '⭐'.repeat(Number(stars)) }))),
      );
    },
  },
  modals: {
    async ticketm(ctx) {
      assertSupportGuild(ctx);
      await assertCanOpen(ctx.userId);
      const [category] = ctx.args;
      const parentId = supportChannel('tickets');
      const parent = parentId ? await ctx.guild.channels.fetch(parentId).catch(() => null) : null;
      if (!parent) throw new ValidationError('support:errors.not_set_up');
      const subject = String(ctx.field('subject') ?? '').trim();
      const details = String(ctx.field('details') ?? '').trim();
      const thread = await parent.threads.create({
        name: `🎫 ${ctx.t(`support:tickets.categories.${category}`)} · ${ctx.discordUser.username}`.slice(
          0,
          100,
        ),
        type: ChannelType.PrivateThread,
        invitable: false,
        autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
      });
      await thread.members.add(ctx.userId);
      const ticket = await openTicket({
        userId: ctx.userId,
        guildId: ctx.guildId,
        channelId: thread.id,
        category,
        subject,
      });
      await thread.send(ticketCard(ticket, { details, staffRole: supportRole('staff') }));
      return ctx.reply(ephemeral('success', ctx.t('support:tickets.opened', { channel: `<#${thread.id}>` })));
    },
    async tclosem(ctx) {
      const [ticketId] = ctx.args;
      const reason = String(ctx.field('reason') ?? '').trim() || null;
      const ticket = await closeTicket({ ticketId, closedBy: ctx.userId, reason });
      await ctx.update(ticketCard(ticket));
      const thread = ctx.interaction.channel;
      try {
        const modlog = supportChannel('modlog');
        if (modlog) {
          const file = await buildTranscript(thread, ticket);
          const channel = await ctx.guild.channels.fetch(modlog);
          await channel.send({
            ...view(
              alert(
                'info',
                translator(supportLocale())('support:tickets.closed_log', {
                  id: ticket.id,
                  user: `<@${ticket.userId}>`,
                  by: `<@${ctx.userId}>`,
                }),
              ),
            ),
            files: [file],
          });
        }
        const owner = await users.getUser(ticket.userId);
        const t = translator(users.userLocale(owner));
        await ctx.client.users
          .fetch(ticket.userId)
          .then((user) => user.send(ratingPrompt(ticket, t)))
          .catch(() => {});
        await thread.setLocked(true).catch(() => {});
        await thread.setArchived(true).catch(() => {});
      } catch (error) {
        log.warn({ err: error, ticket: ticket.id }, 'ticket close side effects failed');
      }
      return null;
    },
  },
});
