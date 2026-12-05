import { items as itemsService, ValidationError } from '@mintora/core';
import { allItems, countItem, getItem, itemLabel, itemName } from '@mintora/core/items/index.js';
import {
  buyFromMarket,
  isSellable,
  marketBoard,
  marketQuote,
  sellAll,
  sellToMarket,
} from '@mintora/core/market/index.js';
import { alert, button, card, select, tabsRow, view } from '@mintora/discord-ui';
import { marketBoardImage } from '@mintora/discord-ui/canvas/index.js';
import { AttachmentBuilder } from 'discord.js';
import { defineCommand, o } from '../../framework/define.js';
import { amountChoices, parseQuantity } from '../../lib/amounts.js';
import { amountModal, economyFooter, mention } from '../../lib/ui.js';

const CATEGORIES = ['resource', 'material', 'food'];
const TABS = [...CATEGORIES, 'mine'];
const TAB_EMOJI = { resource: '🪨', material: '🧱', food: '🍞', mine: '🎒' };
const PAGE_SIZE = 12;

/** Owned quantities by item key (inventory rows are summed). */
async function ownedMap(userId) {
  const owned = new Map();
  for (const row of await itemsService.getInventory(null, userId))
    owned.set(row.itemKey, (owned.get(row.itemKey) ?? 0) + row.quantity);
  return owned;
}

const unitPrice = (unit) => BigInt(Math.max(1, Math.round(unit)));

/**
 * Market board: an image of price tiles (icon, price, 24h change, sparkline,
 * stock, what you own) instead of a long text list; a 🎒 tab with only the
 * member's own sellable items.
 */
export async function boardView(ctx, category = 'resource', page = 0) {
  const { t, f } = ctx;
  const tab = TABS.includes(category) ? category : 'resource';
  const owned = await ownedMap(ctx.userId);
  const board = (await marketBoard(tab === 'mine' ? null : tab))
    .filter(({ item }) => tab !== 'mine' || owned.get(item.key))
    .sort((a, b) =>
      tab === 'mine'
        ? (owned.get(b.item.key) ?? 0) * b.unit - (owned.get(a.item.key) ?? 0) * a.unit
        : (owned.get(b.item.key) ? 1 : 0) - (owned.get(a.item.key) ? 1 : 0),
    );
  const pages = Math.max(1, Math.ceil(board.length / PAGE_SIZE));
  const current = Math.min(Math.max(0, Number(page) || 0), pages - 1);
  const shown = board.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const files = [];
  const body = [];

  if (shown.length) {
    const png = await marketBoardImage({
      tiles: shown.map(({ item, unit, change, stock, points }) => ({
        emoji: item.emoji,
        name: itemName(item, t),
        price: f.num(unitPrice(unit)),
        change,
        points,
        stock: t('work:market.stock_short', { stock: f.compact(stock) }),
        owned: owned.get(item.key) ? `× ${f.num(owned.get(item.key))}` : null,
        highlight: tab !== 'mine' && Boolean(owned.get(item.key)),
      })),
    });
    files.push(new AttachmentBuilder(png, { name: 'market.png' }));
    body.push({ gallery: [{ url: 'attachment://market.png', description: t('work:market.title') }] });
  }

  const movers = board.filter(({ change }) => Math.abs(change) > 0.001).sort((a, b) => b.change - a.change);
  const summary = [];
  if (movers.length && movers[0].change > 0)
    summary.push(
      `📈 ${t('work:market.top_up')} · ${movers[0].item.emoji} **${itemName(movers[0].item, t)}** ${f.delta(movers[0].change, { icons: false })}`,
    );
  const last = movers[movers.length - 1];
  if (last && last.change < 0)
    summary.push(
      `📉 ${t('work:market.top_down')} · ${last.item.emoji} **${itemName(last.item, t)}** ${f.delta(last.change, { icons: false })}`,
    );
  const ownedValue = board.reduce(
    (sum, { item, unit }) => sum + unitPrice(unit) * BigInt(owned.get(item.key) ?? 0),
    0n,
  );
  if (ownedValue > 0n) summary.push(`🎒 ${t('work:market.mine_value', { amount: f.money(ownedValue) })}`);
  if (!board.length && tab === 'mine')
    summary.push(t('work:market.empty_mine', { work: mention('work'), explore: mention('explore') }));
  if (summary.length) body.push(summary.join('\n'));
  body.push(`-# ${t('work:market.board_hint')}`);

  const sellable = board.some(({ item }) => owned.get(item.key));
  const rows = [
    tabsRow(
      TABS.map((key) => ({
        key,
        label: key === 'mine' ? t('work:market.mine') : t(`work:market.categories.${key}`),
        emoji: TAB_EMOJI[key],
      })),
      tab,
      (key) => ctx.id('cat', key, 0),
    ),
  ];
  if (shown.length)
    rows.push([
      select({
        id: ctx.id('item'),
        placeholder: t('work:market.choose'),
        options: shown.map(({ item, unit, change }) => ({
          label: itemName(item, t),
          value: item.key,
          emoji: item.emoji,
          description: [
            `${f.num(unitPrice(unit))} ${ctx.brand.currencySymbol ?? ''}`.trim(),
            change ? f.delta(change, { icons: false }) : null,
            owned.get(item.key) ? t('common:amounts.owned', { count: f.num(owned.get(item.key)) }) : null,
          ]
            .filter(Boolean)
            .join(' · ')
            .slice(0, 100),
        })),
      }),
    ]);
  rows.push([
    button({ id: ctx.id('pg', tab, current - 1), emoji: '◀️', disabled: current === 0 }),
    button({
      id: ctx.id('ref', tab, current),
      label: t('work:market.page', { page: current + 1, pages }),
      emoji: '🔄',
    }),
    button({ id: ctx.id('pg', tab, current + 1), emoji: '▶️', disabled: current >= pages - 1 }),
    button({
      id: ctx.id('sellall', tab),
      label:
        tab === 'mine'
          ? t('work:market.sell_everything')
          : t('work:market.sell_all', { category: t(`work:market.categories.${tab}`) }),
      emoji: '💰',
      style: 'success',
      disabled: !sellable,
    }),
  ]);

  return view(
    card({
      accent: 'market',
      icon: '🏪',
      title: t('work:market.title'),
      subtitle: tab === 'mine' ? t('work:market.mine') : t(`work:market.categories.${tab}`),
      body,
      rows,
      footer: economyFooter(ctx),
    }),
    { files },
  );
}

export async function itemView(ctx, itemKey) {
  const { t, f } = ctx;
  const item = getItem(itemKey);
  const have = await countItem(null, ctx.userId, itemKey);
  const one = await marketQuote(itemKey, 1, 'sell');
  const all = have > 0 ? await marketQuote(itemKey, have, 'sell') : null;
  const buy = await marketQuote(itemKey, 1, 'buy');
  return view(
    card({
      accent: 'market',
      icon: item.emoji,
      title: itemName(item, t),
      subtitle: t(`common:rarity.${item.rarity}`),
      body: [
        t(`items:${item.key}.desc`),
        '---',
        {
          fields: [
            [`💰 ${t('work:market.sell_price')}`, f.money(BigInt(Math.max(1, Math.round(one.unit))))],
            [
              `🛒 ${t('work:market.buy_price')}`,
              one.stock > 0 ? f.money(BigInt(Math.round(buy.unit))) : t('work:market.no_stock_short'),
            ],
            [`🎒 ${t('work:market.owned')}`, f.num(have)],
            [`📦 ${t('work:market.city_stock')}`, f.num(one.stock)],
            all ? [`💵 ${t('work:market.sell_all_value')}`, f.money(all.total)] : null,
            [
              `📊 ${t('work:market.demand')}`,
              `${f.bar(Math.min(3, one.multiplier), 3, 10)} ×${f.fixed(one.multiplier)}`,
            ],
          ],
          inline: true,
        },
        `-# ${t('work:market.slippage_hint')}`,
      ],
      rows: [
        [
          button({ id: ctx.id('sell', itemKey, 1), label: `${t('common:sell')} 1`, disabled: have < 1 }),
          button({ id: ctx.id('sell', itemKey, 10), label: `${t('common:sell')} 10`, disabled: have < 10 }),
          button({
            id: ctx.id('sell', itemKey, 'all'),
            label: `${t('common:sell')} ${t('common:all')}`,
            style: 'success',
            disabled: have < 1,
          }),
          button({ id: ctx.id('sellm', itemKey), label: `${t('common:sell')}…`, disabled: have < 1 }),
          button({
            id: ctx.id('buym', itemKey),
            label: `${t('common:buy')}…`,
            style: 'primary',
            disabled: one.stock < 1,
          }),
        ],
        [button({ id: ctx.id('cat', item.category), label: t('common:back'), emoji: '↩️' })],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

function saleLine(ctx, sale) {
  return ctx.t('work:market.sold', {
    item: itemLabel(sale.item, ctx.t, sale.qty),
    amount: ctx.f.money(sale.net),
    fee: ctx.f.money(sale.fee),
  });
}

async function doSell(ctx, itemKey, qtyInput) {
  const have = await countItem(null, ctx.userId, itemKey);
  const qty = parseQuantity(qtyInput, have);
  if (!Number.isInteger(qty) || qty <= 0) throw new ValidationError('errors:invalid_amount');
  return sellToMarket({
    userId: ctx.userId,
    itemKey,
    qty,
    operationId: ctx.interaction.id,
    guildId: ctx.guildId,
  });
}

function itemChoices(ctx, filter) {
  const query = String(ctx.focused()?.value ?? '').toLowerCase();
  return allItems()
    .filter(filter)
    .map((item) => ({ name: `${item.emoji} ${itemName(item, ctx.t)}`.slice(0, 100), value: item.key }))
    .filter((choice) => !query || choice.name.toLowerCase().includes(query) || choice.value.includes(query))
    .slice(0, 25);
}

export default defineCommand({
  name: 'market',
  module: 'market',
  guards: { level: 3 },
  options: [
    o.sub('view', [o.string('category', { choices: CATEGORIES })]),
    o.sub('sell', [
      o.string('item', { required: true, autocomplete: true }),
      o.string('quantity', { maxLength: 20, autocomplete: true }),
    ]),
    o.sub('buy', [
      o.string('item', { required: true, autocomplete: true }),
      o.int('quantity', { required: true, min: 1, max: 10000 }),
    ]),
  ],
  async autocomplete(ctx) {
    const focused = ctx.focused();
    if (ctx.sub() === 'buy') return itemChoices(ctx, isSellable);
    if (focused?.name === 'quantity') {
      const itemKey = ctx.interaction.options.getString('item');
      const have = itemKey ? await countItem(null, ctx.userId, itemKey) : 0;
      return amountChoices(ctx, {
        available: have,
        format: (value) => ctx.t('common:amounts.pieces', { count: ctx.f.num(value) }),
      });
    }
    // selling: only what the member owns, with the quantity they can sell
    const owned = await ownedMap(ctx.userId);
    const query = String(focused?.value ?? '').toLowerCase();
    const choices = [...owned.entries()]
      .map(([key, qty]) => [getItem(key), qty])
      .filter(([item, qty]) => qty > 0 && isSellable(item))
      .map(([item, qty]) => ({
        name: `${item.emoji} ${itemName(item, ctx.t)} — ${ctx.t('common:amounts.owned', { count: ctx.f.num(qty) })}`.slice(
          0,
          100,
        ),
        value: item.key,
      }))
      .filter((choice) => !query || choice.name.toLowerCase().includes(query) || choice.value.includes(query))
      .slice(0, 25);
    return choices.length ? choices : [{ name: `🎒 ${ctx.t('work:market.no_sellable')}`, value: '_none' }];
  },
  async run(ctx) {
    const sub = ctx.sub();
    if (sub === 'sell') {
      const sale = await doSell(ctx, ctx.str('item', true), ctx.str('quantity') ?? 'all');
      return ctx.reply(view(alert('success', ctx.t('work:market.title'), saleLine(ctx, sale))));
    }
    if (sub === 'buy') {
      const result = await buyFromMarket({
        userId: ctx.userId,
        itemKey: ctx.str('item', true),
        qty: ctx.int('quantity', true),
        operationId: ctx.interaction.id,
        guildId: ctx.guildId,
      });
      return ctx.reply(
        view(
          alert(
            'success',
            ctx.t('work:market.title'),
            ctx.t('work:market.bought', {
              item: itemLabel(result.item, ctx.t, result.qty),
              amount: ctx.f.money(result.total),
            }),
          ),
        ),
      );
    }
    return ctx.reply(await boardView(ctx, ctx.str('category') ?? 'resource'));
  },
  components: {
    async cat(ctx) {
      return ctx.update(await boardView(ctx, ctx.args[0], 0));
    },
    async pg(ctx) {
      return ctx.update(await boardView(ctx, ctx.args[0], Number(ctx.args[1])));
    },
    async ref(ctx) {
      return ctx.update(await boardView(ctx, ctx.args[0], Number(ctx.args[1])));
    },
    async item(ctx) {
      return ctx.update(await itemView(ctx, ctx.values[0]));
    },
    async sell(ctx) {
      const sale = await doSell(ctx, ctx.args[0], ctx.args[1]);
      await ctx.update(await itemView(ctx, ctx.args[0]));
      return ctx.followUp(
        view(alert('success', ctx.t('work:market.title'), saleLine(ctx, sale)), { ephemeral: true }),
      );
    },
    async sellm(ctx) {
      return ctx.showModal(
        amountModal(ctx, {
          id: ctx.id('sellq', ctx.args[0]),
          title: ctx.t('common:sell'),
          label: ctx.t('common:amount'),
          placeholder: `10 · 250 · ${ctx.t('common:amounts.all').toLowerCase()} · ${ctx.t('common:amounts.half').toLowerCase()} · %25`,
        }),
      );
    },
    async buym(ctx) {
      return ctx.showModal(
        amountModal(ctx, {
          id: ctx.id('buyq', ctx.args[0]),
          title: ctx.t('common:buy'),
          label: ctx.t('common:amount'),
          placeholder: '10',
        }),
      );
    },
    async sellall(ctx) {
      const results = await sellAll({
        userId: ctx.userId,
        category: ctx.args[0] === 'mine' ? null : ctx.args[0],
        operationId: ctx.interaction.id,
        guildId: ctx.guildId,
      });
      await ctx.update(await boardView(ctx, ctx.args[0]));
      const total = results.reduce((sum, sale) => sum + sale.net, 0n);
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('work:market.title'),
            [
              ...results.map((sale) => saleLine(ctx, sale)),
              `**${ctx.t('common:total')}: ${ctx.f.money(total)}**`,
            ].join('\n'),
          ),
          { ephemeral: true },
        ),
      );
    },
    async sellhaul(ctx) {
      const results = await sellAll({
        userId: ctx.userId,
        category: 'resource',
        operationId: ctx.interaction.id,
        guildId: ctx.guildId,
      });
      const total = results.reduce((sum, sale) => sum + sale.net, 0n);
      return ctx.reply(
        view(
          alert(
            'success',
            ctx.t('work:market.title'),
            [
              ...results.map((sale) => saleLine(ctx, sale)),
              `**${ctx.t('common:total')}: ${ctx.f.money(total)}**`,
            ].join('\n') || ctx.t('common:none'),
          ),
          { ephemeral: true },
        ),
      );
    },
  },
  modals: {
    async sellq(ctx) {
      const sale = await doSell(ctx, ctx.args[0], String(ctx.field('amount') ?? '').trim() || 'all');
      await ctx.update(await itemView(ctx, ctx.args[0]));
      return ctx.followUp(
        view(alert('success', ctx.t('work:market.title'), saleLine(ctx, sale)), { ephemeral: true }),
      );
    },
    async buyq(ctx) {
      const qty = parseQuantity(String(ctx.field('amount') ?? '').trim() || '0', 1_000_000);
      if (!Number.isInteger(qty) || qty <= 0) throw new ValidationError('errors:invalid_amount');
      const result = await buyFromMarket({
        userId: ctx.userId,
        itemKey: ctx.args[0],
        qty,
        operationId: ctx.interaction.id,
        guildId: ctx.guildId,
      });
      await ctx.update(await itemView(ctx, ctx.args[0]));
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('work:market.title'),
            ctx.t('work:market.bought', {
              item: itemLabel(result.item, ctx.t, result.qty),
              amount: ctx.f.money(result.total),
            }),
          ),
          { ephemeral: true },
        ),
      );
    },
  },
});

export { itemChoices };
