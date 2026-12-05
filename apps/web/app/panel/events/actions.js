'use server';

import { getEnv } from '@mintora/config';
import { AppError, audit, effects } from '@mintora/core';
import { EVENT_TYPES } from '@mintora/core/content/live-events.js';
import { supportChannel, supportRole } from '@mintora/core/support/config.js';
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
import { giveawayView, liveEventView } from '@mintora/discord-ui';
import { z } from 'zod';
import { amountOf, parse, runAction } from '@/lib/actions.js';
import { discordApi, supportI18n } from '@/lib/discord.js';

const EFFECT_KINDS = Object.values(effects.EFFECTS);

function requireDiscord(channelKey) {
  const api = discordApi();
  if (!api) throw new AppError('panel.errors.no_token');
  const guildId = getEnv().SUPPORT_GUILD_ID;
  const channelId = supportChannel(channelKey);
  if (!guildId || !channelId) throw new AppError('panel.errors.support_not_setup');
  return { api, guildId, channelId };
}

export async function startGiveawayAction(_prev, formData) {
  return runAction('events.manage', formData, async ({ member, form, t }) => {
    const input = parse(
      z.object({
        title: z.string().trim().min(3).max(120),
        winners: z.coerce.number().int().min(1).max(20),
        hours: z.coerce
          .number()
          .min(0.1)
          .max(24 * 14),
        minLevel: z.coerce.number().int().min(1).max(500),
        minAccountDays: z.coerce.number().int().min(0).max(3650),
      }),
      form,
    );
    const coins = amountOf(form.coins);
    const { api, guildId, channelId } = requireDiscord('giveaways');
    const giveaway = await createGiveaway({
      guildId,
      channelId,
      title: input.title,
      prize: { coins: Number(coins) },
      winners: input.winners,
      durationMs: input.hours * 3_600_000,
      requirements: { minLevel: input.minLevel, minAccountDays: input.minAccountDays },
      hostId: member.userId,
    });
    const message = await api.send(
      channelId,
      giveawayView(supportI18n(), giveaway, { ping: supportRole('ping_giveaways') }),
    );
    await setGiveawayMessage(giveaway.id, message.id);
    await audit.audit(null, {
      actorId: member.userId,
      action: 'giveaway.start',
      targetType: 'giveaway',
      targetId: giveaway.id,
      after: { title: input.title, coins },
      source: 'panel',
    });
    return t('panel:events.giveaway_started', { id: giveaway.id });
  });
}

export async function endGiveawayAction(_prev, formData) {
  return runAction('events.manage', formData, async ({ member, form, t }) => {
    const input = parse(
      z.object({ id: z.coerce.number().int().positive(), mode: z.enum(['end', 'reroll']) }),
      form,
    );
    const api = discordApi();
    let count;
    if (input.mode === 'end') {
      const { winners } = await endGiveaway({ giveawayId: input.id });
      count = winners.length;
    } else {
      const { winners } = await rerollGiveaway({ giveawayId: input.id, count: 1 });
      count = winners.length;
    }
    const giveaway = await getGiveaway(input.id);
    if (api && giveaway?.messageId)
      await api
        .edit(giveaway.channelId, giveaway.messageId, giveawayView(supportI18n(), giveaway))
        .catch(() => {});
    await audit.audit(null, {
      actorId: member.userId,
      action: `giveaway.${input.mode}`,
      targetType: 'giveaway',
      targetId: input.id,
      after: { winners: count },
      source: 'panel',
    });
    return t(input.mode === 'end' ? 'panel:events.giveaway_ended' : 'panel:events.giveaway_rerolled', {
      count,
    });
  });
}

export async function startEventAction(_prev, formData) {
  return runAction('events.manage', formData, async ({ member, form, t }) => {
    const input = parse(z.object({ type: z.enum(EVENT_TYPES) }), form);
    const { api, guildId, channelId } = requireDiscord('events');
    if (await runningLiveEvent(guildId)) throw new AppError('panel.errors.event_running');
    const i18n = supportI18n();
    const event = await startLiveEvent({ type: input.type, guildId, channelId, locale: i18n.locale });
    const message = await api.send(
      channelId,
      liveEventView(i18n, event, { ping: supportRole('ping_events') }),
    );
    await setEventMessage(event.id, message.id);
    await audit.audit(null, {
      actorId: member.userId,
      action: 'event.start',
      targetType: 'event',
      targetId: event.id,
      after: { type: input.type },
      source: 'panel',
    });
    return t('panel:events.event_started', { type: t(`events:types.${input.type}`) });
  });
}

export async function endEventAction(_prev, formData) {
  return runAction('events.manage', formData, async ({ member, form, t }) => {
    const input = parse(z.object({ id: z.coerce.number().int().positive() }), form);
    const { event } = await endLiveEvent({ eventId: input.id });
    const api = discordApi();
    if (api && event.messageId && event.channelId)
      await api.edit(event.channelId, event.messageId, liveEventView(supportI18n(), event)).catch(() => {});
    await audit.audit(null, {
      actorId: member.userId,
      action: 'event.end',
      targetType: 'event',
      targetId: input.id,
      source: 'panel',
    });
    return t('panel:events.event_ended');
  });
}

export async function startEffectAction(_prev, formData) {
  return runAction('events.manage', formData, async ({ member, form, t }) => {
    const input = parse(
      z.object({
        kind: z.enum(EFFECT_KINDS),
        multiplier: z.coerce.number().min(1.05).max(5),
        hours: z.coerce.number().min(0.25).max(72),
      }),
      form,
    );
    const effect = await effects.startEffect({
      kind: input.kind,
      multiplier: input.multiplier,
      durationMs: input.hours * 3_600_000,
      source: 'panel',
      meta: { actorId: member.userId },
    });
    await audit.audit(null, {
      actorId: member.userId,
      action: 'effect.start',
      targetType: 'effect',
      targetId: effect.id,
      after: input,
      source: 'panel',
    });
    return t('panel:events.effect_started', { kind: t(`panel:events.effects.${input.kind}`) });
  });
}
