import { users } from '@mintora/core';
import { RARITY_EMOJI, SHOP_CATEGORIES } from '@mintora/core/content/items.js';
import { countItem, getItem, itemLabel, itemName } from '@mintora/core/items/index.js';
import { isUsable } from '@mintora/core/items/use.js';
import { buyItem, dealsFor, shopCatalog } from '@mintora/core/shop/index.js';
import { vatRate } from '@mintora/core/tax/index.js';
import { button, card, paginationRow, select, view } from '@mintora/discord-ui';
import { defineCommand, o } from '../../framework/define.js';
import { parseQuantity } from '../../lib/amounts.js';
import { amountModal, balances, economyFooter } from '../../lib/ui.js';

const PAGE_SIZE = 8;
export const CATEGORY_ICONS = Object.freeze({
  food: '🍔',
  tool: '⛏️',
  consumable: '🧪',
  security: '🔒',
  diploma: '🎓',
  upgrade: '💳',
  vehicle: '🚗',
  crate: '📦',
  pet_egg: '🥚',
  pet_food: '🦴',
  cosmetic: '🎨',
  collectible: '🏆',
});

function categorySelect(ctx, active) {
  return select({
    id: ctx.id('cat'),
    placeholder: ctx.t('assets:shop.choose_category'),
    options: SHOP_CATEGORIES.map((category) => ({
      label: ctx.t(`work:inventory.categories.${category}`),
      value: category,
      emoji: CATEGORY_ICONS[category],
      default: category === active,
    })),
  });
}

function dealLine(ctx, entry) {
  const { t, f } = ctx;
  const off = entry.deal.kind === 'daily' ? ` · **−${f.pct(entry.deal.discount, true)}**` : '';
  const regular = entry.regular && entry.regular > entry.price ? ` ~~${f.money(entry.regular)}~~` : '';
  return `${itemLabel(entry.item, t)} · ${f.money(entry.price)}${regular}${off}\n-# ${t('assets:shop.stock', { left: entry.left, stock: entry.deal.stock })} · ${t('assets:shop.per_user', { bought: entry.bought, max: entry.deal.perUser })}`;
}

export async function shopHome(ctx) {
  const { t, f } = ctx;
  const user = await users.getUser(ctx.userId);
  const deals = await dealsFor(user, 'daily');
  const black = await dealsFor(user, 'black');
  const { wallet } = await balances(ctx.userId);
  return view(
    card({
      accent: 'shop',
      icon: '🛍️',
      title: t('assets:shop.title'),
      subtitle: t('assets:shop.subtitle', { wallet: f.money(wallet) }),
      body: [
        deals.length
          ? `**🔥 ${t('assets:shop.deals')}** · ${t('assets:shop.until', { when: f.rel(deals[0].deal.endsAt) })}\n${deals.map((entry) => dealLine(ctx, entry)).join('\n')}`
          : `-# ${t('assets:shop.no_deals')}`,
        black.length ? `🕶️ **${t('assets:shop.black_open', { when: f.rel(black[0].deal.endsAt) })}**` : null,
        `-# ${t('assets:shop.hint')}`,
      ],
      rows: [
        [categorySelect(ctx, null)],
        [
          ...deals.slice(0, 4).map((entry) =>
            button({
              id: ctx.id('deal', entry.deal.id),
              label: `${f.pct(entry.deal.discount, true)}`,
              emoji: entry.item.emoji,
              style: 'success',
              disabled: entry.left < 1 || entry.bought >= entry.deal.perUser,
            }),
          ),
          ...(black.length
            ? [button({ id: ctx.id('black'), label: t('assets:shop.black'), emoji: '🕶️', style: 'danger' })]
            : []),
        ],
      ],
      footer: economyFooter(ctx, t('assets:shop.vat_note', { rate: f.pct(vatRate()) })),
    }),
  );
}

export async function categoryView(ctx, category, page = 1) {
  const { t, f } = ctx;
  const user = await users.getUser(ctx.userId);
  const entries = shopCatalog(user, category);
  const pages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
  const current = Math.min(pages, Math.max(1, page));
  const slice = entries.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const lines = slice.map(({ item, price, locked }) => {
    const lock = locked ? ` · 🔒 ${t('common:level')} ${item.levelReq}` : '';
    const supply = item.maxSupply ? ` · #${f.num(item.issued ?? 0)}/${f.num(item.maxSupply)}` : '';
    return `${RARITY_EMOJI[item.rarity] ?? '⚪'} ${itemLabel(item, t)} · **${f.money(price)}**${lock}${supply}\n-# ${t(`items:${item.key}.desc`)}`;
  });
  return view(
    card({
      accent: 'shop',
      icon: CATEGORY_ICONS[category] ?? '🛍️',
      title: t(`work:inventory.categories.${category}`),
      subtitle: t('assets:shop.prices_note'),
      body: [lines.join('\n') || t('assets:shop.empty')],
      rows: [
        [categorySelect(ctx, category)],
        slice.length
          ? [
              select({
                id: ctx.id('pick'),
                placeholder: t('assets:shop.choose_item'),
                options: slice.map(({ item, price, locked }) => ({
                  label: itemName(item, t).slice(0, 100),
                  description: `${f.money(price)}${locked ? ` · 🔒 ${item.levelReq}` : ''}`.slice(0, 100),
                  value: item.key,
                  emoji: item.emoji,
                })),
              }),
            ]
          : null,
        pages > 1
          ? paginationRow({
              page: current,
              pages,
              makeId: (target, tag) => ctx.id('page', category, target, tag),
            })
          : null,
        [button({ id: ctx.id('home'), label: t('assets:shop.title'), emoji: '🛍️' })],
      ].filter(Boolean),
      footer: economyFooter(ctx),
    }),
  );
}

/** How many more units this player may buy (Infinity when nothing limits it). */
export function purchaseLimit(item, owned, entry = null) {
  let max = Number.POSITIVE_INFINITY;
  if (item.data?.unique) max = Math.min(max, owned > 0 ? 0 : 1);
  if (item.data?.maxStack) max = Math.min(max, item.data.maxStack - owned);
  if (entry) max = Math.min(max, entry.deal.perUser - entry.bought, entry.left);
  return Math.max(0, max);
}

async function itemView(ctx, key, dealId = null) {
  const { t, f } = ctx;
  const item = getItem(key);
  const user = await users.getUser(ctx.userId);
  const entry = dealId
    ? [...(await dealsFor(user, 'daily')), ...(await dealsFor(user, 'black'))].find(
        (candidate) => String(candidate.deal.id) === String(dealId),
      )
    : null;
  const unit =
    entry?.price ??
    shopCatalog(user, item.category).find((candidate) => candidate.item.key === key)?.price ??
    0n;
  const owned = await countItem(null, ctx.userId, key);
  const single = !item.stackable || item.data?.unique;
  const maxQty = purchaseLimit(item, owned, entry);
  // only offer quantities the player can actually buy; a limit below 10 gets its own "max" button
  const presets = (single ? [1] : [1, 5, 10]).filter((qty) => qty <= Math.max(1, maxQty));
  if (!single && maxQty > 1 && maxQty < 10 && !presets.includes(maxQty)) presets.push(maxQty);
  const qtyButtons = presets.map((qty) =>
    button({
      id: ctx.id('buy', key, qty, dealId ?? 0),
      label: `${qty}× · ${f.money(unit * BigInt(qty))}`,
      emoji: '🛒',
      style: qty === 1 ? 'success' : 'secondary',
      disabled: maxQty < 1,
    }),
  );
  if (!single && maxQty > 10)
    qtyButtons.push(
      button({ id: ctx.id('buyq', key, dealId ?? 0), label: t('assets:shop.other_qty'), emoji: '✏️' }),
    );
  return view(
    card({
      accent: 'shop',
      icon: item.emoji,
      title: itemName(item, t),
      subtitle: `${t(`common:rarity.${item.rarity}`)} · ${t(`work:inventory.categories.${item.category}`)} · ${t('assets:shop.owned', { count: owned })}`,
      body: [
        t(`items:${item.key}.desc`),
        `💵 ${f.money(unit)} ${t('assets:shop.plus_vat')}`,
        item.levelReq > 1 ? `-# ${t('common:level')} ${item.levelReq}+` : null,
      ],
      rows: [
        qtyButtons,
        [
          button({
            id: entry ? ctx.id('home') : ctx.id('cat', item.category),
            label: ctx.t('common:back'),
            emoji: '↩️',
          }),
        ],
      ],
    }),
  );
}

function receiptView(ctx, result) {
  const { t, f } = ctx;
  const { item, qty, receipt } = result;
  const serials = result.serials?.length
    ? `\n🔢 ${result.serials.map((serial) => `#${serial}/${item.maxSupply}`).join(', ')}`
    : '';
  return view(
    card({
      accent: 'success',
      icon: '🧾',
      title: t('assets:shop.receipt_title'),
      body: [
        `${itemLabel(item, t, qty)}${serials}`,
        {
          fields: [
            [t('assets:shop.net'), f.money(receipt.net)],
            [t('assets:shop.vat', { rate: f.pct(receipt.vatRate) }), f.money(receipt.vat)],
            [t('common:total'), f.money(receipt.total, { bold: true })],
          ],
        },
        `-# ${t('assets:shop.receipt_note')}`,
      ],
      rows: [
        [
          ...(isUsable(item)
            ? [button({ id: ctx.id('use', item.key), label: t('common:use'), emoji: '✨', style: 'success' })]
            : []),
          button({ id: ctx.id('item', item.key), label: t('assets:shop.buy_again'), emoji: '🔁' }),
          button({ id: ctx.id('home'), label: t('assets:shop.title'), emoji: '🛍️' }),
        ],
      ],
    }),
  );
}

async function blackView(ctx) {
  const { t, f } = ctx;
  const user = await users.getUser(ctx.userId);
  const offers = await dealsFor(user, 'black');
  return view(
    card({
      accent: 0x111111,
      icon: '🕶️',
      title: t('assets:shop.black'),
      subtitle: offers.length
        ? t('assets:shop.black_closes', { when: f.rel(offers[0].deal.endsAt) })
        : t('assets:shop.black_closed'),
      body: [
        offers.map((entry) => dealLine(ctx, entry)).join('\n') || t('assets:shop.black_closed'),
        `-# ${t('assets:shop.black_hint')}`,
      ],
      rows: [
        offers.map((entry) =>
          button({
            id: ctx.id('deal', entry.deal.id),
            label: f.money(entry.price),
            emoji: entry.item.emoji,
            style: 'danger',
            disabled: entry.left < 1 || entry.bought >= entry.deal.perUser,
          }),
        ),
        [button({ id: ctx.id('home'), label: t('common:back'), emoji: '↩️' })],
      ],
    }),
  );
}

async function purchase(ctx, key, qty, dealId) {
  const result = await buyItem({
    userId: ctx.userId,
    itemKey: key,
    qty,
    dealId: Number(dealId) || null,
    operationId: ctx.interaction.id,
  });
  return ctx.update(receiptView(ctx, result));
}

export default defineCommand({
  name: 'shop',
  module: 'shop',
  options: [o.string('category', { choices: [...SHOP_CATEGORIES] })],
  async run(ctx) {
    const category = ctx.str('category');
    return ctx.reply(category ? await categoryView(ctx, category) : await shopHome(ctx));
  },
  components: {
    async home(ctx) {
      return ctx.update(await shopHome(ctx));
    },
    async cat(ctx) {
      return ctx.update(await categoryView(ctx, ctx.values[0] ?? ctx.args[0]));
    },
    async page(ctx) {
      return ctx.update(await categoryView(ctx, ctx.args[0], Number(ctx.args[1]) || 1));
    },
    async pick(ctx) {
      return ctx.update(await itemView(ctx, ctx.values[0]));
    },
    async item(ctx) {
      return ctx.update(await itemView(ctx, ctx.args[0]));
    },
    async deal(ctx) {
      const user = await users.getUser(ctx.userId);
      const entry = [...(await dealsFor(user, 'daily')), ...(await dealsFor(user, 'black'))].find(
        (candidate) => String(candidate.deal.id) === ctx.args[0],
      );
      if (!entry) return ctx.update(await shopHome(ctx));
      return ctx.update(await itemView(ctx, entry.item.key, entry.deal.id));
    },
    async black(ctx) {
      return ctx.update(await blackView(ctx));
    },
    async buy(ctx) {
      const [key, qty, dealId] = ctx.args;
      return purchase(ctx, key, Number(qty) || 1, dealId);
    },
    async buyq(ctx) {
      const [key, dealId] = ctx.args;
      return ctx.showModal(
        amountModal(ctx, {
          id: ctx.id('qty', key, dealId),
          title: ctx.t('assets:shop.other_qty'),
          label: ctx.t('assets:shop.qty_label'),
          placeholder: '25',
        }),
      );
    },
    async use(ctx) {
      const { useWithAnimation } = await import('../work/inventory.js');
      return useWithAnimation(ctx, ctx.args[0], 1);
    },
  },
  modals: {
    async qty(ctx) {
      const [key, dealId] = ctx.args;
      const qty = parseQuantity(String(ctx.field('amount') ?? '').trim() || '0', 1_000_000);
      return purchase(ctx, key, Number.isInteger(qty) ? qty : 0, dealId);
    },
  },
});
