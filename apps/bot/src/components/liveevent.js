import { supportLocale } from '@mintora/core/support/config.js';
import {
  answerEvent,
  bidAuction,
  claimChest,
  endLiveEvent,
  getLiveEvent,
  hitBoss,
  votePrediction,
} from '@mintora/core/support/live-events.js';
import { alert, formatter, liveEventView, modal, view } from '@mintora/discord-ui';
import { translator } from '@mintora/i18n';
import { defineComponents } from '../framework/define.js';
import { balances, parseAmountInput } from '../lib/ui.js';

const i18n = () => ({ t: translator(supportLocale()), f: formatter(supportLocale()) });
const notice = (ctx, kind, key, vars) => view(alert(kind, ctx.t(key, vars)), { ephemeral: true });

/** Buttons and modals of live events (trivia, math, word hunt, chest, boss, prediction, auction). */
export default defineComponents({
  prefix: 'liveevent',
  module: 'support',
  guards: { economy: true },
  components: {
    async answer(ctx) {
      const [eventId, option] = ctx.args;
      const result = await answerEvent({ eventId, userId: ctx.userId, answer: Number(option) });
      await ctx.update(liveEventView(i18n(), result.event));
      return ctx.followUp(answerNotice(ctx, result));
    },
    async ask(ctx) {
      const event = await getLiveEvent(ctx.args[0]);
      return ctx.showModal(
        modal({
          id: ctx.id('answerm', event.id),
          title: ctx.t(`events:types.${event.type}`),
          fields: [{ id: 'answer', label: ctx.t('events:answer'), max: 40 }],
        }),
      );
    },
    async open(ctx) {
      const result = await claimChest({ eventId: ctx.args[0], userId: ctx.userId });
      await ctx.update(liveEventView(i18n(), result.event));
      return ctx.followUp(notice(ctx, 'success', 'events:chest_won', { amount: ctx.f.money(result.amount) }));
    },
    async hit(ctx) {
      const result = await hitBoss({
        eventId: ctx.args[0],
        userId: ctx.userId,
        now: ctx.interaction.createdTimestamp ?? Date.now(),
      });
      const event = result.defeated ? (await endLiveEvent({ eventId: result.event.id })).event : result.event;
      await ctx.update(liveEventView(i18n(), event));
      return ctx.followUp(
        notice(ctx, result.defeated ? 'success' : 'info', result.crit ? 'events:hit_crit' : 'events:hit', {
          damage: result.damage,
        }),
      );
    },
    async vote(ctx) {
      const [eventId, side] = ctx.args;
      const result = await votePrediction({ eventId, userId: ctx.userId, side });
      await ctx.update(liveEventView(i18n(), result.event));
      return ctx.followUp(notice(ctx, 'success', 'events:voted'));
    },
    async bid(ctx) {
      return ctx.showModal(
        modal({
          id: ctx.id('bidm', ctx.args[0]),
          title: ctx.t('events:bid'),
          fields: [{ id: 'amount', label: ctx.t('events:bid_label'), placeholder: '500k', max: 20 }],
        }),
      );
    },
  },
  modals: {
    async answerm(ctx) {
      const result = await answerEvent({
        eventId: ctx.args[0],
        userId: ctx.userId,
        answer: ctx.field('answer'),
      });
      await ctx.update(liveEventView(i18n(), result.event));
      return ctx.followUp(answerNotice(ctx, result));
    },
    async bidm(ctx) {
      const { wallet } = await balances(ctx.userId);
      const amount = parseAmountInput(ctx.field('amount'), wallet);
      const result = await bidAuction({ eventId: ctx.args[0], userId: ctx.userId, amount });
      await ctx.update(liveEventView(i18n(), result.event));
      return ctx.followUp(
        notice(ctx, 'success', result.extended ? 'events:bid_extended' : 'events:bid_placed', {
          amount: ctx.f.money(amount),
        }),
      );
    },
  },
});

function answerNotice(ctx, result) {
  if (!result.correct) return notice(ctx, 'warning', 'events:wrong');
  if (result.rank)
    return notice(ctx, 'success', 'events:correct_rank', {
      rank: result.rank,
      amount: ctx.f.money(result.amount),
    });
  return notice(ctx, 'info', 'events:correct_late');
}
