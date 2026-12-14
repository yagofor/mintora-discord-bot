import { items as itemsService, monetary } from '@mintora/core';
import { CATEGORIES } from '@mintora/core/content/items.js';
import { getItem, itemLabel, itemName } from '@mintora/core/items/index.js';
import { isUsable, useItem } from '@mintora/core/items/use.js';
import { alert, button, card, paginationRow, select, view } from '@mintora/discord-ui';
import { defineCommand, o } from '../../framework/define.js';
import { economyFooter } from '../../lib/ui.js';
import { describeEffect } from '../../work/effects.js';

const PER_PAGE = 12;

function group(rows) {
  const map = new Map();
  for (const row of rows) {
    const item = getItem(row.itemKey);
    if (!item) continue;
    const entry = map.get(row.itemKey) ?? { item, quantity: 0, rows: [] };
    entry.quantity += row.quantity;
    entry.rows.push(row);
    map.set(row.itemKey, entry);
  }
  return [...map.values()];
}

export async function inventoryView(ctx, { category = 'all', page = 1, target } = {}) {
  const { t, f } = ctx;
  const ownerId = target?.id ?? ctx.userId;
  const entries = group(await itemsService.getInventory(null, ownerId)).filter(
    (entry) => category === 'all' || entry.item.category === category,
  );
  const pages = Math.max(1, Math.ceil(entries.length / PER_PAGE));
  const current = Math.min(Math.max(1, page), pages);
  const slice = entries.slice((current - 1) * PER_PAGE, current * PER_PAGE);
  const cpi = monetary.monetarySnapshot().cpi / 100;
  const total = entries.reduce(
    (sum, entry) =>
      sum + Number(entry.item.sellValue ?? entry.item.basePrice ?? 0n) * 0.5 * entry.quantity * cpi,
    0,
  );
  const lines = slice.map(({ item, quantity, rows }) => {
    const durability = item.data?.durability
      ? ` · 🧰 ${rows.map((row) => `${row.durability}/${item.data.durability}`).join(', ')}`
      : '';
    const serial = rows.find((row) => row.serial)
      ? ` · #${rows
          .map((row) => row.serial)
          .filter(Boolean)
          .join(', #')}`
      : '';
    return `${item.emoji} **${itemName(item, t)}** ×${f.num(quantity)}${durability}${serial}`;
  });
  const own = ownerId === ctx.userId;
  const categories = [
    ...new Set(group(await itemsService.getInventory(null, ownerId)).map((entry) => entry.item.category)),
  ];
  return view(
    card({
      accent: 'shop',
      icon: '🎒',
      title: t('work:inventory.title'),
      subtitle: t('work:inventory.subtitle', {
        count: f.num(entries.reduce((sum, entry) => sum + entry.quantity, 0)),
        value: f.money(BigInt(Math.round(total)), { compact: 'auto' }),
      }),
      body: [lines.join('\n') || t('work:inventory.empty')],
      rows: [
        [
          select({
            id: ctx.id('cat'),
            placeholder: t('work:inventory.filter'),
            options: [
              { label: t('common:all'), value: 'all', emoji: '🎒', default: category === 'all' },
              ...CATEGORIES.filter((key) => categories.includes(key)).map((key) => ({
                label: t(`work:inventory.categories.${key}`),
                value: key,
                default: category === key,
              })),
            ],
          }),
        ],
        own && slice.length
          ? [
              select({
                id: ctx.id('item'),
                placeholder: t('work:inventory.choose'),
                options: slice.map(({ item, quantity }) => ({
                  label: `${itemName(item, t)} ×${quantity}`,
                  value: item.key,
                  emoji: item.emoji,
                })),
              }),
            ]
          : null,
        pages > 1
          ? paginationRow({ page: current, pages, makeId: (p, slot) => ctx.id('page', category, p, slot) })
          : null,
      ],
      footer: economyFooter(ctx),
    }),
  );
}

export async function itemCard(ctx, key, { result = null } = {}) {
  const { t } = ctx;
  const item = getItem(key);
  const quantity = await itemsService.countItem(null, ctx.userId, key);
  return view(
    card({
      accent: 'shop',
      icon: item.emoji,
      title: itemName(item, t),
      subtitle: `${t(`common:rarity.${item.rarity}`)} · ${t(`work:inventory.categories.${item.category}`)} · ×${quantity}`,
      // the outcome of the last use (crate loot, energy…) stays on the card the player clicked
      body: [
        t(`items:${item.key}.desc`),
        ...(result ? ['---', `✅ ${describeEffect(ctx, result.effect)}`] : []),
      ],
      rows: [
        [
          button({
            id: ctx.id('use', key),
            label: t('common:use'),
            emoji: '✨',
            style: 'success',
            disabled: !isUsable(item) || quantity < 1,
          }),
          button({ id: ctx.id('cat', 'all'), label: t('common:back'), emoji: '↩️' }),
        ],
      ],
    }),
  );
}

export async function doUse(ctx, key, qty) {
  const result = await useItem({ userId: ctx.userId, itemKey: key, qty, operationId: ctx.interaction.id });
  return view(
    alert('success', itemLabel(result.item, ctx.t, result.qty), describeEffect(ctx, result.effect)),
    { ephemeral: true },
  );
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref());
export const CRATE_FRAME_MS = { value: 900 };

/** Crates get a short opening animation before the loot is revealed. */
export async function useWithAnimation(ctx, key, qty) {
  const item = getItem(key);
  const payload = await doUse(ctx, key, qty);
  if (item?.category !== 'crate') return ctx.reply(payload);
  await ctx.reply(
    view(
      card({
        accent: 'shop',
        icon: item.emoji,
        title: ctx.t('assets:crates.opening', { crate: itemName(item, ctx.t) }),
        body: [`# ${item.emoji} 💫`, `-# ${ctx.t('assets:crates.shaking')}`],
      }),
      { ephemeral: true },
    ),
  );
  await sleep(CRATE_FRAME_MS.value);
  return ctx.interaction.editReply(payload);
}

export default [
  defineCommand({
    name: 'inventory',
    module: 'general',
    guards: { economy: true },
    options: [o.user('user')],
    async run(ctx) {
      const target = ctx.userOption('user');
      return ctx.reply(await inventoryView(ctx, { target: target && !target.bot ? target : null }));
    },
    components: {
      async cat(ctx) {
        return ctx.update(await inventoryView(ctx, { category: ctx.values[0] ?? ctx.args[0] ?? 'all' }));
      },
      async page(ctx) {
        return ctx.update(await inventoryView(ctx, { category: ctx.args[0], page: Number(ctx.args[1]) }));
      },
      async item(ctx) {
        return ctx.update(await itemCard(ctx, ctx.values[0]));
      },
      async use(ctx) {
        const key = ctx.args[0];
        const result = await useItem({
          userId: ctx.userId,
          itemKey: key,
          qty: 1,
          operationId: ctx.interaction.id,
        });
        return ctx.update(await itemCard(ctx, key, { result }));
      },
    },
  }),
  defineCommand({
    name: 'use',
    module: 'general',
    guards: { economy: true },
    options: [
      o.string('item', { required: true, autocomplete: true }),
      o.int('quantity', { min: 1, max: 100 }),
    ],
    async autocomplete(ctx) {
      const query = String(ctx.focused()?.value ?? '').toLowerCase();
      const rows = await itemsService.getInventory(null, ctx.userId);
      const seen = new Set();
      return rows
        .map((row) => getItem(row.itemKey))
        .filter((item) => item && isUsable(item) && !seen.has(item.key) && seen.add(item.key))
        .map((item) => ({ name: `${item.emoji} ${itemName(item, ctx.t)}`.slice(0, 100), value: item.key }))
        .filter((choice) => !query || choice.name.toLowerCase().includes(query))
        .slice(0, 25);
    },
    async run(ctx) {
      return useWithAnimation(ctx, ctx.str('item', true), ctx.int('quantity') ?? 1);
    },
  }),
];
