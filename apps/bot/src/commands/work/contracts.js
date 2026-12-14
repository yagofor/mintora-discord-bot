import {
  activeContracts,
  contributionsOf,
  deliver,
  MIN_BUFF_CONTRIBUTORS,
  topContributors,
} from '@mintora/core/contracts/index.js';
import { countItem, getItem, itemLabel } from '@mintora/core/items/index.js';
import { alert, button, card, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter, progressLines } from '../../lib/ui.js';

export async function contractsView(ctx) {
  const { t, f } = ctx;
  const list = await activeContracts();
  const mine = await contributionsOf(
    null,
    ctx.userId,
    list.map((contract) => contract.id),
  );
  const blocks = [];
  const buttons = [];
  for (const contract of list) {
    const item = getItem(contract.itemKey);
    const have = await countItem(null, ctx.userId, contract.itemKey);
    const top = await topContributors(null, contract.id, 3);
    const buff = contract.buff?.kind ? t(`work:contracts.buffs.${contract.buff.kind}`) : '';
    blocks.push(
      [
        `${item.emoji} **${itemLabel(item, t, contract.targetQty)}** · ${t('work:contracts.pool', { pool: f.money(contract.rewardPool, { compact: 'auto' }) })}`,
        `${f.bar(contract.deliveredQty, contract.targetQty, 14)} ${f.num(contract.deliveredQty)}/${f.num(contract.targetQty)}`,
        `-# ⏳ ${f.rel(contract.endsAt)} · 🎁 ${buff} · 🎒 ${f.num(have)} · ${t('work:contracts.yours', { qty: f.num(mine.get(contract.id) ?? 0) })}${top.length ? ` · 🏅 ${top.map((entry) => `<@${entry.userId}> ${entry.qty}`).join(', ')}` : ''}`,
      ].join('\n'),
    );
    buttons.push(
      button({
        id: ctx.id('give', contract.id),
        label: t('work:contracts.deliver', { item: item.emoji }),
        style: 'success',
        disabled: have < 1,
      }),
    );
  }
  return view(
    card({
      accent: 'work',
      icon: '📜',
      title: t('work:contracts.title'),
      subtitle: t('work:contracts.subtitle'),
      body: blocks.length
        ? blocks.flatMap((block, index) => (index ? ['---', block] : [block]))
        : [t('work:contracts.none')],
      rows: [[...buttons, button({ id: ctx.id('refresh'), emoji: '🔄' })]],
      footer: economyFooter(ctx, t('work:contracts.footer', { min: MIN_BUFF_CONTRIBUTORS })),
    }),
  );
}

export default defineCommand({
  name: 'contracts',
  module: 'contracts',
  guards: { level: 4 },
  async run(ctx) {
    return ctx.reply(await contractsView(ctx));
  },
  components: {
    async refresh(ctx) {
      return ctx.update(await contractsView(ctx));
    },
    async give(ctx) {
      const contracts = await activeContracts();
      const contract = contracts.find((entry) => entry.id === Number(ctx.args[0]));
      const have = contract ? await countItem(null, ctx.userId, contract.itemKey) : 0;
      const result = await deliver({
        userId: ctx.userId,
        contractId: ctx.args[0],
        qty: have,
        operationId: ctx.interaction.id,
      });
      await ctx.update(await contractsView(ctx));
      const lines = [
        ctx.t('work:contracts.delivered', {
          item: itemLabel(getItem(result.contract.itemKey), ctx.t, result.amount),
        }),
      ];
      if (result.settlement)
        lines.push(
          `🎉 ${
            result.settlement.payouts.length >= MIN_BUFF_CONTRIBUTORS
              ? ctx.t('work:contracts.fulfilled')
              : ctx.t('work:contracts.fulfilled_solo', { min: MIN_BUFF_CONTRIBUTORS })
          }`,
        );
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('work:contracts.title'),
            [...lines, ...progressLines(ctx, result.xp)].join('\n'),
          ),
          { ephemeral: true },
        ),
      );
    },
  },
});
