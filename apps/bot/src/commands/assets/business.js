import { users } from '@mintora/core';
import {
  businessPrice,
  businessSlots,
  buyBusiness,
  collectBusinesses,
  ownedBusinesses,
  upgradeBusiness,
} from '@mintora/core/assets/businesses.js';
import {
  BUSINESS_MAP,
  BUSINESSES,
  MAX_BUSINESS_LEVEL,
  upgradeCost,
} from '@mintora/core/content/businesses.js';
import { getItem, itemLabel } from '@mintora/core/items/index.js';
import { price } from '@mintora/core/monetary/index.js';
import { alert, button, card, select, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter } from '../../lib/ui.js';

const name = (ctx, key) => ctx.t(`assets:business.names.${key}`);

export async function businessView(ctx) {
  const { t, f } = ctx;
  const user = await users.getUser(ctx.userId);
  const owned = await ownedBusinesses(null, ctx.userId);
  const slots = await businessSlots(null, user);
  const pending = owned.reduce((sum, row) => sum + row.pending.gross, 0n);
  const manager =
    user.flags?.autoManagerUntil && new Date(user.flags.autoManagerUntil) > new Date()
      ? new Date(user.flags.autoManagerUntil)
      : null;
  const lines = owned.map((row) => {
    const business = row.business;
    const input = business.input
      ? ` · ${itemLabel(getItem(business.input.item), t)} +${f.pct(business.input.boost, true)}`
      : '';
    return `${business.emoji} **${name(ctx, row.businessKey)}** · Lv ${row.level}/${MAX_BUSINESS_LEVEL} · ${f.money(row.pending.gross)}\n-# ${f.bar(row.pending.hours, business.capHours, 8)} ${Math.floor(row.pending.hours)}/${business.capHours}h${row.pending.full ? ` · ⚠️ ${t('assets:business.full')}` : ''}${input}`;
  });
  return view(
    card({
      accent: 'assets',
      icon: '🏪',
      title: t('assets:business.title'),
      subtitle: t('assets:business.subtitle', { used: owned.length, slots }),
      body: [
        lines.join('\n') || t('assets:business.none'),
        manager ? `🤵 ${t('assets:business.manager', { until: f.rel(manager) })}` : null,
        `-# ${t('assets:business.hint')}`,
      ],
      rows: [
        [
          button({
            id: ctx.id('collect'),
            label: t('assets:business.collect', { amount: f.money(pending) }),
            emoji: '💰',
            style: 'success',
            disabled: pending <= 0n,
          }),
          button({
            id: ctx.id('shop'),
            label: t('assets:business.buy'),
            emoji: '🛒',
            style: 'primary',
            disabled: owned.length >= slots,
          }),
        ],
        owned.length
          ? [
              select({
                id: ctx.id('upgrade'),
                placeholder: t('assets:business.upgrade_placeholder'),
                options: owned
                  .filter((row) => row.level < MAX_BUSINESS_LEVEL)
                  .slice(0, 25)
                  .map((row) => ({
                    label: `${name(ctx, row.businessKey)} → Lv ${row.level + 1}`,
                    description: f.money(price(upgradeCost(row.business, row.level)), { compact: 'auto' }),
                    value: String(row.id),
                    emoji: row.business.emoji,
                  })),
              }),
            ]
          : null,
      ].filter((entry) => entry && (!Array.isArray(entry) || entry.length)),
      footer: economyFooter(ctx),
    }),
  );
}

async function catalogView(ctx) {
  const { t, f } = ctx;
  const user = await users.getUser(ctx.userId);
  const lines = BUSINESSES.map((business) => {
    const locked = user.level < business.level && !(user.prestige > 0);
    return `${business.emoji} **${name(ctx, business.key)}** · ${f.money(businessPrice(business), { compact: 'auto' })}${locked ? ` · 🔒 ${business.level}` : ''}\n-# ${t('assets:business.line', { revenue: f.money(price(business.revenue)), cap: business.capHours })}`;
  });
  return view(
    card({
      accent: 'assets',
      icon: '🛒',
      title: t('assets:business.catalog'),
      body: [lines.join('\n')],
      rows: [
        [
          select({
            id: ctx.id('pick'),
            placeholder: t('assets:business.buy_placeholder'),
            options: BUSINESSES.map((business) => ({
              label: name(ctx, business.key),
              description: f.money(businessPrice(business), { compact: 'auto' }),
              value: business.key,
              emoji: business.emoji,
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
  const business = BUSINESS_MAP.get(key);
  return view(
    card({
      accent: 'warning',
      icon: business.emoji,
      title: t('assets:business.confirm_title', { name: name(ctx, key) }),
      body: [
        t('assets:business.confirm_body', {
          price: f.money(businessPrice(business)),
          revenue: f.money(price(business.revenue)),
          cap: business.capHours,
        }),
      ],
      rows: [
        [
          button({ id: ctx.id('buy', key), label: t('common:buy'), emoji: '🔑', style: 'success' }),
          button({ id: ctx.id('shop'), label: t('common:cancel'), emoji: '✖️' }),
        ],
      ],
    }),
  );
}

export default defineCommand({
  name: 'business',
  module: 'business',
  guards: { level: 15, feature: 'businesses' },
  async run(ctx) {
    return ctx.reply(await businessView(ctx));
  },
  components: {
    async home(ctx) {
      return ctx.update(await businessView(ctx));
    },
    async shop(ctx) {
      return ctx.update(await catalogView(ctx));
    },
    async pick(ctx) {
      return ctx.update(confirmView(ctx, ctx.values[0]));
    },
    async buy(ctx) {
      const result = await buyBusiness({
        userId: ctx.userId,
        key: ctx.args[0],
        operationId: ctx.interaction.id,
      });
      await ctx.update(await businessView(ctx));
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('assets:business.bought', {
              name: name(ctx, result.business.key),
              price: ctx.f.money(result.cost),
            }),
          ),
          { ephemeral: true },
        ),
      );
    },
    async collect(ctx) {
      const result = await collectBusinesses({ userId: ctx.userId, operationId: ctx.interaction.id });
      await ctx.update(await businessView(ctx));
      const lines = [
        ctx.t('assets:business.collected', { net: ctx.f.money(result.net), tax: ctx.f.money(result.tax) }),
      ];
      if (result.lost > 0n)
        lines.push(
          `🔥 ${ctx.t('assets:business.incident', { lost: ctx.f.money(result.lost), insured: ctx.f.money(result.insured) })}`,
        );
      return ctx.followUp(
        view(alert(result.lost > 0n ? 'warning' : 'success', lines.join('\n')), { ephemeral: true }),
      );
    },
    async upgrade(ctx) {
      const result = await upgradeBusiness({
        userId: ctx.userId,
        businessId: ctx.values[0],
        operationId: ctx.interaction.id,
      });
      await ctx.update(await businessView(ctx));
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('assets:business.upgraded', {
              name: name(ctx, result.business.key),
              level: result.row.level,
              cost: ctx.f.money(result.cost),
            }),
          ),
          { ephemeral: true },
        ),
      );
    },
  },
});
