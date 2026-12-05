import { ValidationError } from '@mintora/core';
import { modal } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { balances, parseAmountInput, withPrefix } from '../../lib/ui.js';
import { confirmView } from './pay.js';

/** Right-click → Apps → Send money: amount modal, then the regular /pay confirmation. */
export default defineCommand({
  name: 'Send money',
  type: 2,
  prefix: 'paymenu',
  module: 'economy',
  guards: { feature: 'pay', guildOnly: true },
  async run(ctx) {
    const target = ctx.interaction.targetUser;
    if (target.bot) throw new ValidationError('errors:bot_target');
    if (target.id === ctx.userId) throw new ValidationError('errors:self_target');
    return ctx.showModal(
      modal({
        id: ctx.id('amount', target.id),
        title: ctx.t('economy:pay.menu_title', { user: target.globalName ?? target.username }),
        fields: [
          { id: 'amount', label: ctx.t('economy:pay.amount'), placeholder: '1.5k', max: 20 },
          { id: 'note', label: ctx.t('economy:pay.note'), required: false, max: 200, style: 'paragraph' },
        ],
      }),
    );
  },
  modals: {
    async amount(ctx) {
      const target = await ctx.client.users.fetch(ctx.args[0]);
      const { wallet } = await balances(ctx.userId);
      const amount = parseAmountInput(ctx.field('amount'), wallet);
      const note = String(ctx.field('note') ?? '').trim() || null;
      return ctx.reply(await confirmView(withPrefix(ctx, 'pay'), target, amount, note));
    },
  },
});
