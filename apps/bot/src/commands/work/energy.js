import { items as itemsService, users } from '@mintora/core';
import { getItem, itemLabel } from '@mintora/core/items/index.js';
import { useItem } from '@mintora/core/items/use.js';
import { button, card, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter, mention } from '../../lib/ui.js';

export async function energyView(ctx) {
  const { t, f } = ctx;
  const user = await users.getUser(ctx.userId);
  const state = users.energyOf(user);
  const inventory = await itemsService.getInventory(null, ctx.userId);
  const foods = inventory
    .map((row) => ({ row, item: getItem(row.itemKey) }))
    .filter(({ item }) => item && (item.category === 'food' || item.key === 'energy_potion'))
    .sort((a, b) => b.item.data.energy - a.item.data.energy)
    .slice(0, 4);
  return view(
    card({
      accent: 'work',
      icon: '⚡',
      title: t('work:energy.title'),
      body: [
        `## ${state.energy} / ${state.max}\n${f.bar(state.energy, state.max, 16)}`,
        state.nextAt
          ? `${t('work:energy.next', { when: f.rel(state.nextAt) })} · ${t('work:energy.full', { when: f.rel(state.fullAt) })}`
          : t('work:energy.is_full'),
        '---',
        foods.length
          ? `**${t('work:energy.food')}**\n${foods.map(({ row, item }) => `${itemLabel(item, t, row.quantity)} · +${item.data.energy} ⚡`).join('\n')}`
          : t('work:energy.no_food', { shop: mention('shop'), craft: mention('craft') }),
      ],
      rows: [
        [
          ...foods.map(({ item }) =>
            button({
              id: ctx.id('eat', item.key),
              emoji: item.emoji,
              label: `+${item.data.energy}`,
              style: 'success',
              disabled: state.energy >= state.max && !item.data.overflow,
            }),
          ),
          button({ id: ctx.id('refresh'), emoji: '🔄', label: t('common:refresh') }),
        ],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

export default defineCommand({
  name: 'energy',
  module: 'work',
  guards: { economy: false },
  async run(ctx) {
    return ctx.reply(await energyView(ctx));
  },
  components: {
    async refresh(ctx) {
      return ctx.update(await energyView(ctx));
    },
    async eat(ctx) {
      await useItem({ userId: ctx.userId, itemKey: ctx.args[0], qty: 1, operationId: ctx.interaction.id });
      return ctx.update(await energyView(ctx));
    },
  },
});
