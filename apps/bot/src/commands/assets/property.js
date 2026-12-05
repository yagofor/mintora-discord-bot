import {
  BUYBACK_RATE,
  buyProperty,
  collectRent,
  ownedProperties,
  propertyMarket,
  propertyPrice,
  sellProperty,
} from '@mintora/core/assets/properties.js';
import { PROPERTY_MAP, RENT_CAP_DAYS } from '@mintora/core/content/properties.js';
import { receipt } from '@mintora/core/shop/index.js';
import { alert, button, card, select, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter } from '../../lib/ui.js';

const name = (ctx, key) => ctx.t(`assets:property.names.${key}`);

export async function propertyView(ctx) {
  const { t, f } = ctx;
  const owned = await ownedProperties(null, ctx.userId);
  const pending = owned.reduce((sum, row) => sum + row.pendingRent, 0n);
  const lines = owned.map(
    (row) =>
      `${row.property.emoji} **${name(ctx, row.propertyKey)}** #${row.serial} · ${t('assets:property.rent', { amount: f.money(row.pendingRent) })}${row.full ? ` · ⚠️ ${t('assets:property.full')}` : ''}`,
  );
  return view(
    card({
      accent: 'assets',
      icon: '🏠',
      title: t('assets:property.title'),
      subtitle: t('assets:property.subtitle', { count: owned.length }),
      body: [
        lines.join('\n') || t('assets:property.none'),
        `-# ${t('assets:property.hint', { days: RENT_CAP_DAYS })}`,
      ],
      rows: [
        [
          button({
            id: ctx.id('collect'),
            label: t('assets:property.collect', { amount: f.money(pending) }),
            emoji: '💰',
            style: 'success',
            disabled: pending <= 0n,
          }),
          button({ id: ctx.id('market'), label: t('assets:property.market'), emoji: '🏙️', style: 'primary' }),
        ],
        owned.length
          ? [
              select({
                id: ctx.id('sell'),
                placeholder: t('assets:property.sell_placeholder'),
                options: owned.slice(0, 25).map((row) => ({
                  label: `${name(ctx, row.propertyKey)} #${row.serial}`,
                  value: String(row.id),
                  emoji: row.property.emoji,
                })),
              }),
            ]
          : null,
      ].filter(Boolean),
      footer: economyFooter(ctx),
    }),
  );
}

async function marketView(ctx) {
  const { t, f } = ctx;
  const market = await propertyMarket();
  const lines = market.map(
    (entry) =>
      `${entry.emoji} **${name(ctx, entry.key)}** · ${f.money(entry.cost, { compact: 'auto' })} · 🔒 ${entry.level}\n-# ${t('assets:property.line', { rent: f.money(entry.rentPerDay), left: f.num(entry.left), limit: f.num(entry.limit), energy: entry.energyMax })}`,
  );
  return view(
    card({
      accent: 'assets',
      icon: '🏙️',
      title: t('assets:property.market'),
      subtitle: t('assets:property.market_subtitle'),
      body: [lines.join('\n')],
      rows: [
        [
          select({
            id: ctx.id('pick'),
            placeholder: t('assets:property.buy_placeholder'),
            options: market.map((entry) => ({
              label: name(ctx, entry.key),
              description: `${f.money(entry.cost, { compact: 'auto' })} · ${entry.left}/${entry.limit}`,
              value: entry.key,
              emoji: entry.emoji,
            })),
          }),
        ],
        [button({ id: ctx.id('home'), label: t('common:back'), emoji: '↩️' })],
      ],
    }),
  );
}

function confirmView(ctx, key) {
  const { t, f } = ctx;
  const property = PROPERTY_MAP.get(key);
  const bill = receipt(propertyPrice(property));
  return view(
    card({
      accent: 'warning',
      icon: property.emoji,
      title: t('assets:property.confirm_title', { name: name(ctx, key) }),
      body: [
        t('assets:property.confirm_body', { rent: f.money(property.rentPerDay), energy: property.energyMax }),
        {
          fields: [
            [t('assets:shop.net'), f.money(bill.net)],
            [t('assets:shop.vat', { rate: f.pct(bill.vatRate) }), f.money(bill.vat)],
            [t('common:total'), f.money(bill.total, { bold: true })],
          ],
        },
      ],
      rows: [
        [
          button({ id: ctx.id('buy', key), label: t('common:buy'), emoji: '🔑', style: 'success' }),
          button({ id: ctx.id('market'), label: t('common:cancel'), emoji: '✖️' }),
        ],
      ],
    }),
  );
}

async function sellConfirmView(ctx, propertyId) {
  const { t, f } = ctx;
  const row = (await ownedProperties(null, ctx.userId)).find(
    (entry) => String(entry.id) === String(propertyId),
  );
  if (!row) return propertyView(ctx);
  const value = (propertyPrice(row.property) * BigInt(Math.round(BUYBACK_RATE * 100))) / 100n;
  return view(
    card({
      accent: 'warning',
      icon: row.property.emoji,
      title: t('assets:property.sell_title', { name: name(ctx, row.propertyKey), serial: row.serial }),
      body: [t('assets:property.sell_body', { amount: f.money(value), rate: f.pct(BUYBACK_RATE, true) })],
      rows: [
        [
          button({ id: ctx.id('sellok', row.id), label: t('common:sell'), emoji: '💸', style: 'danger' }),
          button({ id: ctx.id('home'), label: t('common:cancel'), emoji: '✖️' }),
        ],
      ],
    }),
  );
}

export default defineCommand({
  name: 'property',
  module: 'property',
  guards: { level: 20, feature: 'properties' },
  async run(ctx) {
    return ctx.reply(await propertyView(ctx));
  },
  components: {
    async home(ctx) {
      return ctx.update(await propertyView(ctx));
    },
    async market(ctx) {
      return ctx.update(await marketView(ctx));
    },
    async pick(ctx) {
      return ctx.update(confirmView(ctx, ctx.values[0]));
    },
    async buy(ctx) {
      const result = await buyProperty({
        userId: ctx.userId,
        key: ctx.args[0],
        operationId: ctx.interaction.id,
      });
      await ctx.update(await propertyView(ctx));
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('assets:property.bought', {
              name: name(ctx, result.property.key),
              serial: result.serial,
              total: ctx.f.money(result.receipt.total),
            }),
          ),
          {
            ephemeral: true,
          },
        ),
      );
    },
    async collect(ctx) {
      const paid = await collectRent({ userId: ctx.userId, operationId: ctx.interaction.id });
      await ctx.update(await propertyView(ctx));
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('assets:property.collected', { net: ctx.f.money(paid.net), tax: ctx.f.money(paid.tax) }),
          ),
          { ephemeral: true },
        ),
      );
    },
    async sell(ctx) {
      return ctx.update(await sellConfirmView(ctx, ctx.values[0]));
    },
    async sellok(ctx) {
      const result = await sellProperty({
        userId: ctx.userId,
        propertyId: ctx.args[0],
        operationId: ctx.interaction.id,
      });
      await ctx.update(await propertyView(ctx));
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('assets:property.sold', {
              name: name(ctx, result.property.key),
              amount: ctx.f.money(result.paid),
            }),
          ),
          { ephemeral: true },
        ),
      );
    },
  },
});
