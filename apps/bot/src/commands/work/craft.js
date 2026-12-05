import { users } from '@mintora/core';
import { craft, feeOf, RECIPE_CATEGORIES, RECIPE_MAP, recipeBook } from '@mintora/core/crafting/index.js';
import { getItem, itemLabel, itemName } from '@mintora/core/items/index.js';
import { alert, button, card, select, tabsRow, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter, progressLines } from '../../lib/ui.js';

const ICONS = { material: '🧱', food: '🍞', tool: '🧰' };

export async function craftHome(ctx, category = 'material') {
  const { t } = ctx;
  const user = await users.getUser(ctx.userId);
  const book = await recipeBook(ctx.userId, user, category);
  const lines = book.map(({ recipe, canCraft, maxTimes, levelOk }) => {
    const output = getItem(recipe.output);
    const status = !levelOk ? `🔒 ${t('common:level')} ${recipe.level}` : canCraft ? `✅ ×${maxTimes}` : '❌';
    const inputs = recipe.inputs.map((input) => `${getItem(input.item)?.emoji}${input.qty}`).join(' + ');
    return `${output.emoji} **${itemName(output, t)}** ×${recipe.qty} ← ${inputs} · ${status}`;
  });
  return view(
    card({
      accent: 'work',
      icon: '🛠️',
      title: t('work:craft.title'),
      subtitle: t('work:craft.subtitle'),
      body: [lines.join('\n')],
      rows: [
        tabsRow(
          RECIPE_CATEGORIES.map((key) => ({
            key,
            label: t(`work:craft.categories.${key}`),
            emoji: ICONS[key],
          })),
          category,
          (key) => ctx.id('cat', key),
        ),
        [
          select({
            id: ctx.id('recipe'),
            placeholder: t('work:craft.choose'),
            options: book.slice(0, 25).map(({ recipe, canCraft }) => ({
              label: `${itemName(getItem(recipe.output), t)} ×${recipe.qty}`,
              value: recipe.key,
              emoji: canCraft ? getItem(recipe.output)?.emoji : '🔸',
            })),
          }),
        ],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

export async function recipeView(ctx, key) {
  const { t, f } = ctx;
  const recipe = RECIPE_MAP.get(key);
  const user = await users.getUser(ctx.userId);
  const [entry] = (await recipeBook(ctx.userId, user, recipe.category)).filter(
    (item) => item.recipe.key === key,
  );
  const output = getItem(recipe.output);
  const inputs = recipe.inputs
    .map((input) => {
      const missing = entry.missing.find((m) => m.item === input.item);
      return `${missing ? '❌' : '✅'} ${itemLabel(getItem(input.item), t, input.qty)}${missing ? ` (−${missing.need})` : ''}`;
    })
    .join('\n');
  return view(
    card({
      accent: 'work',
      icon: output.emoji,
      title: `${itemName(output, t)} ×${recipe.qty}`,
      subtitle: t(`common:rarity.${output.rarity}`),
      body: [
        t(`items:${output.key}.desc`),
        '---',
        `**${t('work:craft.inputs')}**\n${inputs}`,
        `⚡ ${recipe.energy} · 🧾 ${f.money(feeOf(recipe))} · ✨ ${recipe.xp} XP · ${t('common:level')} ${recipe.level}`,
      ],
      rows: [
        [
          button({
            id: ctx.id('make', key, 1),
            label: '×1',
            emoji: '🛠️',
            style: 'success',
            disabled: !entry.canCraft,
          }),
          button({ id: ctx.id('make', key, 5), label: '×5', disabled: entry.maxTimes < 5 }),
          button({
            id: ctx.id('make', key, 'max'),
            label: `${t('common:max')} (${entry.maxTimes})`,
            disabled: entry.maxTimes < 2,
          }),
          button({ id: ctx.id('cat', recipe.category), label: t('common:back'), emoji: '↩️' }),
        ],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

export default defineCommand({
  name: 'craft',
  module: 'crafting',
  guards: { level: 3 },
  async run(ctx) {
    return ctx.reply(await craftHome(ctx));
  },
  components: {
    async cat(ctx) {
      return ctx.update(await craftHome(ctx, ctx.args[0]));
    },
    async recipe(ctx) {
      return ctx.update(await recipeView(ctx, ctx.values[0]));
    },
    async make(ctx) {
      const [key, amount] = ctx.args;
      const user = await users.getUser(ctx.userId);
      const [entry] = (await recipeBook(ctx.userId, user, RECIPE_MAP.get(key).category)).filter(
        (item) => item.recipe.key === key,
      );
      const times = amount === 'max' ? Math.min(50, entry.maxTimes) : Number(amount);
      const result = await craft({
        userId: ctx.userId,
        recipeKey: key,
        times,
        operationId: ctx.interaction.id,
        guildId: ctx.guildId,
      });
      await ctx.update(await recipeView(ctx, key));
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('work:craft.title'),
            [
              ctx.t('work:craft.crafted', {
                item: itemLabel(result.output, ctx.t, result.quantity),
                fee: ctx.f.money(result.fee),
              }),
              ...progressLines(ctx, result.xp),
            ].join('\n'),
          ),
          { ephemeral: true },
        ),
      );
    },
  },
});
