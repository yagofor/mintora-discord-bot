import { items as itemsService } from '@mintora/core';
import {
  browseListings,
  buyListing,
  cancelListing,
  getListing,
  LISTING_HOURS,
  listItem,
  myListings,
} from '@mintora/core/assets/auction.js';
import { CATEGORIES } from '@mintora/core/content/items.js';
import { getItem, itemLabel, itemName } from '@mintora/core/items/index.js';
import { alert, button, card, modal, paginationRow, select, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter, parseAmountInput } from '../../lib/ui.js';

function listingLine(ctx, listing) {
  const { t, f } = ctx;
  const item = getItem(listing.itemKey);
  const serial = listing.instanceData?.serial ? ` #${listing.instanceData.serial}` : '';
  const unit =
    listing.quantity > 1
      ? ` · ${t('assets:auction.unit', { price: f.money(listing.price / BigInt(listing.quantity)) })}`
      : '';
  return `${itemLabel(item, t, listing.quantity)}${serial} · **${f.money(listing.price)}**${unit}\n-# <@${listing.sellerId}> · ${t('assets:auction.ends', { when: f.rel(listing.expiresAt) })}`;
}

export async function auctionView(ctx, { category = null, page = 1 } = {}) {
  const { t } = ctx;
  const { listings, pages } = await browseListings({ category, page });
  const current = Math.min(pages, Math.max(1, page));
  return view(
    card({
      accent: 'assets',
      icon: '🔨',
      title: t('assets:auction.title'),
      subtitle: category ? t(`work:inventory.categories.${category}`) : t('assets:auction.subtitle'),
      body: [
        listings.map((listing) => listingLine(ctx, listing)).join('\n') || t('assets:auction.empty'),
        `-# ${t('assets:auction.hint')}`,
      ],
      rows: [
        [
          select({
            id: ctx.id('cat'),
            placeholder: t('assets:auction.filter'),
            options: [
              { label: t('assets:auction.all'), value: 'all', emoji: '🌐', default: !category },
              ...CATEGORIES.slice(0, 24).map((key) => ({
                label: t(`work:inventory.categories.${key}`),
                value: key,
                default: key === category,
              })),
            ],
          }),
        ],
        listings.length
          ? [
              select({
                id: ctx.id('pick'),
                placeholder: t('assets:auction.buy_placeholder'),
                options: listings.map((listing) => ({
                  label: `${itemName(getItem(listing.itemKey), t)} ×${listing.quantity}`.slice(0, 100),
                  description: ctx.f.money(listing.price).slice(0, 100),
                  value: String(listing.id),
                  emoji: getItem(listing.itemKey)?.emoji,
                })),
              }),
            ]
          : null,
        pages > 1
          ? paginationRow({
              page: current,
              pages,
              makeId: (target, tag) => ctx.id('page', category ?? 'all', target, tag),
            })
          : null,
        [
          button({ id: ctx.id('sell'), label: t('assets:auction.sell'), emoji: '➕', style: 'success' }),
          button({ id: ctx.id('mine'), label: t('assets:auction.mine'), emoji: '📦' }),
        ],
      ].filter(Boolean),
      footer: economyFooter(ctx, t('assets:auction.fees')),
    }),
    { mentions: { users: [] } },
  );
}

async function mineView(ctx) {
  const { t } = ctx;
  const listings = await myListings(ctx.userId);
  return view(
    card({
      accent: 'assets',
      icon: '📦',
      title: t('assets:auction.mine'),
      body: [listings.map((listing) => listingLine(ctx, listing)).join('\n') || t('assets:auction.none')],
      rows: [
        listings.length
          ? [
              select({
                id: ctx.id('cancel'),
                placeholder: t('assets:auction.cancel_placeholder'),
                options: listings.map((listing) => ({
                  label: `${itemName(getItem(listing.itemKey), t)} ×${listing.quantity}`.slice(0, 100),
                  value: String(listing.id),
                  emoji: '↩️',
                })),
              }),
            ]
          : null,
        [button({ id: ctx.id('home'), label: t('common:back'), emoji: '↩️' })],
      ].filter(Boolean),
    }),
    { mentions: { users: [] } },
  );
}

async function sellPickView(ctx) {
  const { t } = ctx;
  const rows = await itemsService.getInventory(null, ctx.userId);
  const seen = new Set();
  const tradeable = rows
    .map((row) => ({ row, item: getItem(row.itemKey) }))
    .filter(({ item }) => item?.tradeable && !seen.has(item.key) && seen.add(item.key))
    .slice(0, 25);
  return view(
    card({
      accent: 'assets',
      icon: '➕',
      title: t('assets:auction.sell'),
      body: [tradeable.length ? t('assets:auction.sell_hint') : t('assets:auction.nothing_to_sell')],
      rows: [
        tradeable.length
          ? [
              select({
                id: ctx.id('sellpick'),
                placeholder: t('assets:auction.sell_placeholder'),
                options: tradeable.map(({ row, item }) => ({
                  label: `${itemName(item, t)}${item.stackable ? ` ×${row.quantity}` : ''}`.slice(0, 100),
                  value: item.key,
                  emoji: item.emoji,
                })),
              }),
            ]
          : null,
        [button({ id: ctx.id('home'), label: t('common:back'), emoji: '↩️' })],
      ].filter(Boolean),
    }),
  );
}

function confirmBuyView(ctx, listing) {
  const { t } = ctx;
  return view(
    card({
      accent: 'warning',
      icon: '🔨',
      title: t('assets:auction.confirm_title'),
      body: [listingLine(ctx, listing)],
      rows: [
        [
          button({
            id: ctx.id('buy', listing.id),
            label: t('assets:auction.buy', { price: ctx.f.money(listing.price) }),
            emoji: '🛒',
            style: 'success',
          }),
          button({ id: ctx.id('home'), label: t('common:cancel'), emoji: '✖️' }),
        ],
      ],
    }),
    { mentions: { users: [] } },
  );
}

export default defineCommand({
  name: 'auction',
  module: 'auction',
  guards: { level: 8, feature: 'auction' },
  async run(ctx) {
    return ctx.reply(await auctionView(ctx));
  },
  components: {
    async home(ctx) {
      return ctx.update(await auctionView(ctx));
    },
    async cat(ctx) {
      const value = ctx.values[0];
      return ctx.update(await auctionView(ctx, { category: value === 'all' ? null : value }));
    },
    async page(ctx) {
      const [category, page] = ctx.args;
      return ctx.update(
        await auctionView(ctx, { category: category === 'all' ? null : category, page: Number(page) || 1 }),
      );
    },
    async pick(ctx) {
      const listing = await getListing(ctx.values[0]);
      return ctx.update(
        listing && listing.status === 'active' ? confirmBuyView(ctx, listing) : await auctionView(ctx),
      );
    },
    async buy(ctx) {
      const result = await buyListing({
        buyerId: ctx.userId,
        listingId: ctx.args[0],
        operationId: ctx.interaction.id,
      });
      await ctx.update(await auctionView(ctx));
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('assets:auction.bought', {
              item: itemLabel(getItem(result.listing.itemKey), ctx.t, result.listing.quantity),
              price: ctx.f.money(result.paid),
            }),
          ),
          {
            ephemeral: true,
          },
        ),
      );
    },
    async mine(ctx) {
      return ctx.update(await mineView(ctx));
    },
    async cancel(ctx) {
      await cancelListing({ sellerId: ctx.userId, listingId: ctx.values[0] });
      return ctx.update(await mineView(ctx));
    },
    async sell(ctx) {
      return ctx.update(await sellPickView(ctx));
    },
    async sellpick(ctx) {
      const item = getItem(ctx.values[0]);
      const fields = [];
      if (item.stackable)
        fields.push({ id: 'qty', label: ctx.t('assets:auction.qty_label'), placeholder: '10', max: 6 });
      fields.push({ id: 'price', label: ctx.t('assets:auction.price_label'), placeholder: '25k', max: 20 });
      fields.push({
        type: 'radio',
        id: 'hours',
        label: ctx.t('assets:auction.duration_label'),
        options: LISTING_HOURS.map((hours) => ({
          label: ctx.t('assets:auction.hours', { hours }),
          value: String(hours),
          default: hours === 24,
        })),
      });
      return ctx.showModal(
        modal({
          id: ctx.id('list', item.key),
          title: ctx.t('assets:auction.sell_title', { item: itemName(item, ctx.t) }),
          fields,
        }),
      );
    },
  },
  modals: {
    async list(ctx) {
      const [key] = ctx.args;
      const askingPrice = parseAmountInput(ctx.field('price'), 0n);
      const quantity = Number.parseInt(String(ctx.field('qty') ?? '1'), 10) || 1;
      const hours = Number(ctx.fieldRadio('hours') ?? 24);
      const listing = await listItem({
        sellerId: ctx.userId,
        itemKey: key,
        quantity,
        askingPrice,
        hours,
        operationId: ctx.interaction.id,
      });
      await ctx.update(await mineView(ctx));
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('assets:auction.listed', {
              item: itemLabel(getItem(key), ctx.t, listing.quantity),
              price: ctx.f.money(listing.price),
              fee: ctx.f.money(listing.fee),
            }),
          ),
          {
            ephemeral: true,
          },
        ),
      );
    },
  },
});
