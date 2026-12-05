import { ValidationError } from '@mintora/core';
import { playInstant } from '@mintora/core/casino/index.js';
import { buyTickets, lotteryOverview } from '@mintora/core/casino/lottery.js';
import { price } from '@mintora/core/monetary/index.js';
import { alert, modal, view } from '@mintora/discord-ui';
import { defineCommand, o } from '../../framework/define.js';
import { lotteryView, scratchView } from './views.js';

export const SCRATCH_TIERS = Object.freeze({ bronze: 100, silver: 1_000, gold: 10_000 });

async function buy(ctx, count) {
  const result = await buyTickets({ userId: ctx.userId, count, operationId: ctx.interaction.id });
  await ctx.update(lotteryView(ctx, await lotteryOverview(ctx.userId)));
  return ctx.followUp(
    view(
      alert(
        'success',
        ctx.t('casino:lottery.bought', {
          count: result.count,
          total: ctx.f.money(result.total),
          owned: result.owned,
        }),
      ),
      { ephemeral: true },
    ),
  );
}

async function scratch(ctx, tier, { update = false } = {}) {
  const key = SCRATCH_TIERS[tier] ? tier : 'bronze';
  const outcome = await playInstant({
    userId: ctx.userId,
    game: 'scratch',
    bet: price(SCRATCH_TIERS[key]),
    operationId: ctx.interaction.id,
    guildId: ctx.guildId,
  });
  const payload = scratchView(ctx, outcome, key);
  return update ? ctx.update(payload) : ctx.reply(payload);
}

export default [
  defineCommand({
    name: 'lottery',
    module: 'lottery',
    guards: { level: 5 },
    async run(ctx) {
      return ctx.reply(lotteryView(ctx, await lotteryOverview(ctx.userId)));
    },
    components: {
      async buy(ctx) {
        return buy(ctx, Number(ctx.args[0]));
      },
      async buyq(ctx) {
        return ctx.showModal(
          modal({
            id: ctx.id('buym'),
            title: ctx.t('casino:lottery.custom'),
            fields: [
              { id: 'count', label: ctx.t('casino:lottery.count_label'), placeholder: '25', min: 1, max: 3 },
            ],
          }),
        );
      },
    },
    modals: {
      async buym(ctx) {
        const count = Number.parseInt(String(ctx.field('count') ?? ''), 10);
        if (!(count > 0)) throw new ValidationError('errors:invalid_amount');
        return buy(ctx, count);
      },
    },
  }),
  defineCommand({
    name: 'scratch',
    module: 'scratch',
    guards: { feature: 'casino' },
    options: [o.string('card', { choices: Object.keys(SCRATCH_TIERS) })],
    async run(ctx) {
      return scratch(ctx, ctx.str('card') ?? 'bronze');
    },
    components: {
      async again(ctx) {
        return scratch(ctx, ctx.args[0], { update: true });
      },
    },
  }),
];
