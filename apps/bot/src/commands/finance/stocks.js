import { ValidationError } from '@mintora/core';
import { getDb } from '@mintora/core/db.js';
import { countItem } from '@mintora/core/items/index.js';
import { candles } from '@mintora/core/stocks/engine.js';
import {
  buyShares,
  cancelOrder,
  GRAMS_PER_BAR,
  getCompany,
  listCompanies,
  openOrders,
  placeOrder,
  portfolio,
  recentTrades,
  refineGold,
  sellShares,
  stockBoard,
  subscribeIpo,
} from '@mintora/core/stocks/trading.js';
import { worldState } from '@mintora/db';
import { alert, button, card, select, tabsRow, view } from '@mintora/discord-ui';
import { lineChart, marketBoardImage } from '@mintora/discord-ui/canvas/index.js';
import { AttachmentBuilder } from 'discord.js';
import { eq } from 'drizzle-orm';
import { defineCommand, o } from '../../framework/define.js';
import { amountChoices, parseQuantity } from '../../lib/amounts.js';
import { amountModal, economyFooter } from '../../lib/ui.js';

const change = (company) => (company.prevClose > 0 ? company.price / company.prevClose - 1 : 0);
const coins = (value) => BigInt(Math.max(0, Math.round(value)));

const PRODUCTION_SECTORS = new Set(['mining', 'farming', 'fishing', 'forestry', 'food', 'energy']);
const TABS = ['all', 'production', 'services', 'mine'];
const TAB_EMOJI = { all: '💹', production: '🏭', services: '🏢', mine: '💼' };
const PAGE_SIZE = 12;

/**
 * Pure renderer for the stock exchange board (visual grid + summary + tabs +
 * pagination + actions), matching the city market board layout.
 */
export async function renderMarketBoard(ctx, { category = 'all', page = 0, listed, ipos, pf }) {
  const { t, f } = ctx;
  const tab = TABS.includes(category) ? category : 'all';
  const owned = new Map(pf.positions.map((position) => [position.ticker, position]));

  const board = listed
    .filter(({ company }) => {
      if (tab === 'mine') return owned.has(company.ticker);
      if (tab === 'production') return PRODUCTION_SECTORS.has(company.sector);
      if (tab === 'services') return !PRODUCTION_SECTORS.has(company.sector);
      return true;
    })
    .sort((a, b) =>
      tab === 'mine'
        ? (owned.get(b.company.ticker)?.value ?? 0) - (owned.get(a.company.ticker)?.value ?? 0)
        : (owned.has(b.company.ticker) ? 1 : 0) - (owned.has(a.company.ticker) ? 1 : 0) ||
          a.company.ticker.localeCompare(b.company.ticker),
    );

  const pages = Math.max(1, Math.ceil(board.length / PAGE_SIZE));
  const current = Math.min(Math.max(0, Number(page) || 0), pages - 1);
  const shown = board.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const files = [];
  const body = [];

  if (shown.length) {
    const png = await marketBoardImage({
      tiles: shown.map(({ company, price, change: delta, points, halted }) => {
        const pos = owned.get(company.ticker);
        return {
          emoji: company.emoji,
          name: company.name,
          sub: `${company.ticker} · ${halted ? t('stocks:market.halted_short') : t(`stocks:sectors.${company.sector}`)}`,
          price: f.num(coins(price)),
          change: delta,
          points,
          owned: pos ? `× ${f.compact(pos.shares)}` : null,
          highlight: tab !== 'mine' && Boolean(pos),
          halted,
        };
      }),
    });
    files.push(new AttachmentBuilder(png, { name: 'stocks.png' }));
    body.push({ gallery: [{ url: 'attachment://stocks.png', description: t('stocks:market.title') }] });
  }

  const movers = board
    .filter(({ change: delta }) => Math.abs(delta) > 0.001)
    .sort((a, b) => b.change - a.change);
  const summary = [];
  if (movers.length && movers[0].change > 0)
    summary.push(
      `📈 ${t('stocks:market.top_up')} · ${movers[0].company.emoji} **${movers[0].company.name}** (${movers[0].company.ticker}) ${f.delta(movers[0].change, { icons: false })}`,
    );
  const last = movers[movers.length - 1];
  if (last && last.change < 0)
    summary.push(
      `📉 ${t('stocks:market.top_down')} · ${last.company.emoji} **${last.company.name}** (${last.company.ticker}) ${f.delta(last.change, { icons: false })}`,
    );
  if (pf.positions.length)
    summary.push(
      `💼 ${t('stocks:market.mine_value', {
        amount: f.money(coins(pf.value)),
        pnl: f.delta(pf.pnl / Math.max(1, pf.cost), { icons: false }),
      })}`,
    );
  if (ipos.length)
    summary.push(`🔔 ${t('stocks:ipo.banner', { names: ipos.map((c) => c.name).join(', ') })}`);
  if (!board.length && tab === 'mine') summary.push(t('stocks:portfolio.empty'));
  if (summary.length) body.push(summary.join('\n'));
  body.push(`-# ${t('stocks:market.board_hint')}`);

  const rows = [
    tabsRow(
      TABS.map((key) => ({
        key,
        label: t(`stocks:market.tabs.${key}`),
        emoji: TAB_EMOJI[key],
      })),
      tab,
      (key) => ctx.id('tab', key, 0),
    ),
  ];
  if (shown.length)
    rows.push([
      select({
        id: ctx.id('view'),
        placeholder: t('stocks:market.choose'),
        options: shown.map(({ company, price, change: delta, halted }) => {
          const pos = owned.get(company.ticker);
          return {
            label: `${company.ticker} · ${company.name}`.slice(0, 100),
            value: company.ticker,
            emoji: company.emoji,
            description: [
              `${f.num(coins(price))} ${ctx.brand.currencySymbol ?? ''}`.trim(),
              delta ? f.delta(delta, { icons: false }) : null,
              halted ? `⏸️ ${t('stocks:market.halted_short')}` : null,
              pos ? t('common:amounts.owned', { count: f.num(pos.shares) }) : null,
            ]
              .filter(Boolean)
              .join(' · ')
              .slice(0, 100),
          };
        }),
      }),
    ]);
  rows.push([
    button({ id: ctx.id('pg', tab, current - 1), emoji: '◀️', disabled: current === 0 }),
    button({
      id: ctx.id('ref', tab, current),
      label: t('stocks:market.page', { page: current + 1, pages }),
      emoji: '🔄',
    }),
    button({ id: ctx.id('pg', tab, current + 1), emoji: '▶️', disabled: current >= pages - 1 }),
  ]);
  rows.push([
    button({ id: ctx.id('pf'), label: t('stocks:portfolio.title'), emoji: '💼', style: 'primary' }),
    button({ id: ctx.id('orders'), label: t('stocks:orders.title'), emoji: '📋' }),
    ipos.length
      ? button({ id: ctx.id('ipo'), label: t('stocks:ipo.title'), emoji: '🔔', style: 'success' })
      : null,
  ]);

  return view(
    card({
      accent: 'stocks',
      icon: '💹',
      title: t('stocks:market.title'),
      subtitle: t(`stocks:market.tabs.${tab}`),
      body,
      rows,
      footer: economyFooter(ctx),
    }),
    { files },
  );
}

/**
 * Stock exchange board: a visual grid of stock tiles (icon, price, 24h change,
 * sparkline, sector/halt status, owned shares) matching the city market board.
 */
export async function marketView(ctx, category = 'all', page = 0) {
  const [{ listed, ipos }, pf] = await Promise.all([stockBoard(), portfolio(null, ctx.userId)]);
  return renderMarketBoard(ctx, { category, page, listed, ipos, pf });
}

export async function tickerView(ctx, ticker, hours = 24) {
  const { t, f } = ctx;
  const company = await getCompany(null, ticker);
  if (!company) throw new ValidationError('stocks:errors.unknown');
  const history = await candles(null, company.ticker, hours);
  const files = [];
  const body = [];
  if (history.length >= 2) {
    const first = history[0].open;
    const png = await lineChart({
      title: `${company.ticker} · ${company.name}`,
      subtitle: hours <= 24 ? t('stocks:view.chart_24h') : t('stocks:view.chart_7d'),
      value: f.money(coins(company.price)),
      change: company.price / first - 1,
      points: history.map((candle) => ({ x: candle.bucket, y: candle.close })),
    });
    files.push(new AttachmentBuilder(png, { name: `${company.ticker}.png` }));
    body.push({ gallery: [{ url: `attachment://${company.ticker}.png`, description: company.name }] });
  }
  const pf = await portfolio(null, ctx.userId);
  const position = pf.positions.find((entry) => entry.ticker === company.ticker);
  const unit = company.kind === 'commodity' ? 'g' : t('stocks:view.shares_unit');
  body.push({
    fields: [
      [`💵 ${t('stocks:view.price')}`, `${f.money(coins(company.price))} ${f.delta(change(company))}`],
      [
        `🏦 ${t('stocks:view.market_cap')}`,
        f.money(coins(company.price * company.totalShares), { compact: true }),
      ],
      [
        `📦 ${t('stocks:view.float')}`,
        `${f.compact(company.floatShares)} / ${f.compact(company.totalShares)} ${unit}`,
      ],
      [`💸 ${t('stocks:view.dividend')}`, company.dividendYield ? f.pct(company.dividendYield) : '—'],
      [`🏷️ ${t('stocks:view.sector')}`, t(`stocks:sectors.${company.sector}`)],
      position
        ? [
            `💼 ${t('stocks:view.position')}`,
            `${f.num(position.shares)} ${unit} · ${f.money(coins(position.value))} (${f.delta(position.pnl / Math.max(1, position.cost))})`,
          ]
        : [`💼 ${t('stocks:view.position')}`, '—'],
    ],
    inline: true,
  });
  if (company.haltedUntil && company.haltedUntil > new Date())
    body.push(`⏸️ ${t('stocks:view.halted', { until: f.rel(company.haltedUntil) })}`);
  const prefix = company.kind === 'commodity' ? `gold:` : '';
  return view(
    card({
      accent: company.kind === 'commodity' ? 'gold' : 'stocks',
      icon: company.emoji,
      title: `${company.name} (${company.ticker})`,
      body,
      rows: [
        [
          button({
            id: ctx.id('buym', company.ticker),
            label: t('common:buy'),
            emoji: '🟢',
            style: 'success',
          }),
          button({
            id: ctx.id('sellm', company.ticker),
            label: t('common:sell'),
            emoji: '🔴',
            style: 'danger',
            disabled: !position,
          }),
          button({
            id: ctx.id('chart', company.ticker, hours <= 24 ? 168 : 24),
            label: hours <= 24 ? '7d' : '24h',
            emoji: '📈',
          }),
          button({ id: ctx.id('market'), label: t('common:back'), emoji: '↩️' }),
        ],
      ],
      footer: economyFooter(ctx, prefix ? undefined : t('stocks:view.fees')),
    }),
    { files },
  );
}

export async function portfolioView(ctx) {
  const { t, f } = ctx;
  const pf = await portfolio(null, ctx.userId);
  const trades = await recentTrades(null, ctx.userId, 5);
  const lines = pf.positions.map(
    (position) =>
      `${position.company.emoji} \`${position.ticker.padEnd(4)}\` ${f.num(position.shares)} · ${f.money(coins(position.value))} ${f.delta(position.pnl / Math.max(1, position.cost))}`,
  );
  const tradeLines = trades.map(
    (trade) =>
      `${trade.side === 'buy' ? '🟢' : '🔴'} ${trade.ticker} ${f.num(trade.shares)} @ ${f.money(coins(trade.price))} · ${f.rel(trade.createdAt)}`,
  );
  return view(
    card({
      accent: 'stocks',
      icon: '💼',
      title: t('stocks:portfolio.title'),
      subtitle: t('stocks:portfolio.subtitle', {
        value: f.money(coins(pf.value)),
        pnl: f.delta(pf.pnl / Math.max(1, pf.cost)),
      }),
      body: [
        lines.join('\n') || t('stocks:portfolio.empty'),
        tradeLines.length ? `---\n**${t('stocks:portfolio.recent')}**\n${tradeLines.join('\n')}` : null,
      ],
      rows: [[button({ id: ctx.id('market'), label: t('stocks:market.title'), emoji: '💹' })]],
      footer: economyFooter(ctx),
    }),
  );
}

export async function ordersView(ctx) {
  const { t, f } = ctx;
  const list = await openOrders(null, ctx.userId);
  const lines = list.map(
    (order) =>
      `#${order.id} ${order.side === 'buy' ? '🟢' : '🔴'} ${t(`stocks:orders.types.${order.type}`)} ${order.ticker} ${f.num(order.shares)} @ ${f.money(coins(order.triggerPrice))} · ${f.rel(order.expiresAt)}`,
  );
  return view(
    card({
      accent: 'stocks',
      icon: '📋',
      title: t('stocks:orders.title'),
      body: [lines.join('\n') || t('stocks:orders.none'), `-# ${t('stocks:orders.hint')}`],
      rows: [
        list.length
          ? [
              select({
                id: ctx.id('cancel'),
                placeholder: t('stocks:orders.cancel'),
                options: list.map((order) => ({
                  label: `#${order.id} ${order.ticker} ${order.side} ${order.shares}`,
                  value: String(order.id),
                })),
              }),
            ]
          : null,
        [button({ id: ctx.id('market'), label: t('common:back'), emoji: '↩️' })],
      ],
    }),
  );
}

export async function ipoView(ctx) {
  const { t, f } = ctx;
  const list = (await listCompanies()).filter(
    (company) => !company.listed && company.ipo && !company.ipo.settled,
  );
  return view(
    card({
      accent: 'stocks',
      icon: '🔔',
      title: t('stocks:ipo.title'),
      body: [
        list
          .map(
            (company) =>
              `${company.emoji} **${company.name}** (\`${company.ticker}\`) · ${f.money(coins(company.ipo.price))} · ${f.compact(company.ipo.shares)} ${t('stocks:view.shares_unit')} · ⏳ ${f.rel(new Date(company.ipo.endsAt))}`,
          )
          .join('\n') || t('stocks:ipo.none'),
        `-# ${t('stocks:ipo.hint')}`,
      ],
      rows: [
        list.length
          ? list.map((company) =>
              button({
                id: ctx.id('subm', company.ticker),
                label: t('stocks:ipo.subscribe', { ticker: company.ticker }),
                style: 'success',
              }),
            )
          : null,
        [button({ id: ctx.id('market'), label: t('common:back'), emoji: '↩️' })],
      ],
    }),
  );
}

function tradeAlert(ctx, side, result, { ephemeral = true } = {}) {
  const { t, f } = ctx;
  const text =
    side === 'buy'
      ? t('stocks:trade.bought', {
          shares: f.num(result.shares),
          ticker: result.company.ticker,
          total: f.money(result.total),
          fee: f.money(result.fee),
        })
      : t('stocks:trade.sold', {
          shares: f.num(result.shares),
          ticker: result.company.ticker,
          net: f.money(result.net),
          tax: f.money(result.tax),
          profit: f.money(result.profit, { sign: true }),
        });
  return view(alert('success', t('stocks:trade.title'), text), { ephemeral });
}

function tickerChoices(ctx, kind) {
  return async () => {
    const query = String(ctx.focused()?.value ?? '').toUpperCase();
    const list = await listCompanies();
    return list
      .filter((company) => company.listed && (!kind || company.kind === kind))
      .filter(
        (company) => !query || company.ticker.includes(query) || company.name.toUpperCase().includes(query),
      )
      .map((company) => ({ name: `${company.ticker} · ${company.name}`, value: company.ticker }))
      .slice(0, 25);
  };
}

const sharesModal = (ctx, action, ticker, title) =>
  amountModal(ctx, {
    id: ctx.id(action, ticker),
    title,
    label: ctx.t('stocks:trade.quantity'),
    placeholder:
      action === 'sellq'
        ? `10 · 250 · ${ctx.t('common:amounts.all').toLowerCase()} · ${ctx.t('common:amounts.half').toLowerCase()} · %25`
        : '10 · 250 · 1k',
  });

const parseShares = (raw, held) => {
  const shares = parseQuantity(String(raw ?? '').trim(), held ?? 0);
  if (!Number.isInteger(shares) || shares <= 0) throw new ValidationError('errors:invalid_amount');
  return shares;
};

const heldShares = async (userId, ticker) =>
  (await portfolio(null, userId)).positions.find((position) => position.ticker === ticker)?.shares ?? 0;

const sharedComponents = {
  async market(ctx) {
    await ctx.defer();
    return ctx.update(await marketView(ctx));
  },
  async tab(ctx) {
    await ctx.defer();
    return ctx.update(await marketView(ctx, ctx.args[0], 0));
  },
  async pg(ctx) {
    await ctx.defer();
    return ctx.update(await marketView(ctx, ctx.args[0], Number(ctx.args[1])));
  },
  async ref(ctx) {
    await ctx.defer();
    return ctx.update(await marketView(ctx, ctx.args[0], Number(ctx.args[1])));
  },
  async view(ctx) {
    await ctx.defer();
    return ctx.update(await tickerView(ctx, ctx.values[0]));
  },
  async chart(ctx) {
    await ctx.defer();
    return ctx.update(await tickerView(ctx, ctx.args[0], Number(ctx.args[1])));
  },
  async pf(ctx) {
    return ctx.update(await portfolioView(ctx));
  },
  async orders(ctx) {
    return ctx.update(await ordersView(ctx));
  },
  async ipo(ctx) {
    return ctx.update(await ipoView(ctx));
  },
  async cancel(ctx) {
    await cancelOrder({ userId: ctx.userId, orderId: ctx.values[0] });
    return ctx.update(await ordersView(ctx));
  },
  async buym(ctx) {
    return ctx.showModal(sharesModal(ctx, 'buyq', ctx.args[0], ctx.t('common:buy')));
  },
  async sellm(ctx) {
    return ctx.showModal(sharesModal(ctx, 'sellq', ctx.args[0], ctx.t('common:sell')));
  },
  async subm(ctx) {
    return ctx.showModal(
      amountModal(ctx, {
        id: ctx.id('subq', ctx.args[0]),
        title: ctx.t('stocks:ipo.title'),
        label: ctx.t('common:amount'),
      }),
    );
  },
};

const sharedModals = {
  async buyq(ctx) {
    const result = await buyShares({
      userId: ctx.userId,
      ticker: ctx.args[0],
      shares: parseShares(ctx.field('amount')),
      operationId: ctx.interaction.id,
    });
    await ctx.update(await tickerView(ctx, ctx.args[0]));
    return ctx.followUp(tradeAlert(ctx, 'buy', result));
  },
  async sellq(ctx) {
    const result = await sellShares({
      userId: ctx.userId,
      ticker: ctx.args[0],
      shares: parseShares(ctx.field('amount'), await heldShares(ctx.userId, ctx.args[0])),
      operationId: ctx.interaction.id,
    });
    await ctx.update(await tickerView(ctx, ctx.args[0]));
    return ctx.followUp(tradeAlert(ctx, 'sell', result));
  },
  async subq(ctx) {
    const { money } = await import('@mintora/core');
    const amount = money.parseAmount(ctx.field('amount'));
    if (!amount) throw new ValidationError('errors:invalid_amount');
    await subscribeIpo({ userId: ctx.userId, ticker: ctx.args[0], amount, operationId: ctx.interaction.id });
    await ctx.update(await ipoView(ctx));
    return ctx.followUp(
      view(
        alert(
          'success',
          ctx.t('stocks:ipo.subscribed', { amount: ctx.f.money(amount), ticker: ctx.args[0] }),
        ),
        { ephemeral: true },
      ),
    );
  },
};

export async function goldView(ctx) {
  const { t, f } = ctx;
  const payload = await tickerView(ctx, 'GOLD', 168);
  const [world] = await getDb().select().from(worldState).where(eq(worldState.key, 'gold'));
  const bars = await countItem(null, ctx.userId, 'gold_bar');
  const extra = card({
    accent: 'gold',
    icon: '⛏️',
    title: t('stocks:gold.reserves'),
    body: [
      t('stocks:gold.underground', {
        grams: f.num(world?.value?.underground ?? 0),
        mined: f.num(world?.value?.mined ?? 0),
      }),
      `-# ${t('stocks:gold.hint')}`,
    ],
    rows: [
      [
        button({
          id: ctx.id('refine'),
          label: t('stocks:gold.refine', { bars, grams: bars * GRAMS_PER_BAR }),
          emoji: '🔥',
          style: 'primary',
          disabled: bars < 1,
        }),
      ],
    ],
  });
  return { ...payload, components: [...payload.components, extra] };
}

export default [
  defineCommand({
    name: 'stocks',
    module: 'stocks',
    guards: { level: 5 },
    options: [
      o.sub('market'),
      o.sub('view', [o.string('ticker', { required: true, autocomplete: true })]),
      o.sub('buy', [
        o.string('ticker', { required: true, autocomplete: true }),
        o.int('shares', { required: true, min: 1, max: 10_000_000 }),
      ]),
      o.sub('sell', [
        o.string('ticker', { required: true, autocomplete: true }),
        o.string('shares', { required: true, maxLength: 20, autocomplete: true }),
      ]),
      o.sub('portfolio'),
      o.sub('order', [
        o.string('ticker', { required: true, autocomplete: true }),
        o.string('side', { required: true, choices: ['buy', 'sell'] }),
        o.string('type', { required: true, choices: ['limit', 'stop'] }),
        o.int('shares', { required: true, min: 1, max: 10_000_000 }),
        o.number('price', { required: true, min: 0.01 }),
      ]),
      o.sub('orders'),
    ],
    async autocomplete(ctx) {
      if (ctx.sub() === 'sell' && ctx.focused()?.name === 'shares') {
        const ticker = String(ctx.interaction.options.getString('ticker') ?? '').toUpperCase();
        return amountChoices(ctx, {
          available: ticker ? await heldShares(ctx.userId, ticker) : 0,
          format: (value) => `${ctx.f.num(value)} ${ctx.t('stocks:view.shares_unit')}`,
        });
      }
      return tickerChoices(ctx)();
    },
    async run(ctx) {
      const sub = ctx.sub();
      switch (sub) {
        case 'view':
          await ctx.defer();
          return ctx.reply(await tickerView(ctx, ctx.str('ticker', true).toUpperCase()));
        case 'buy': {
          const result = await buyShares({
            userId: ctx.userId,
            ticker: ctx.str('ticker', true).toUpperCase(),
            shares: ctx.int('shares', true),
            operationId: ctx.interaction.id,
          });
          return ctx.reply(tradeAlert(ctx, 'buy', result, { ephemeral: false }));
        }
        case 'sell': {
          const ticker = ctx.str('ticker', true).toUpperCase();
          const result = await sellShares({
            userId: ctx.userId,
            ticker,
            shares: parseShares(ctx.str('shares', true), await heldShares(ctx.userId, ticker)),
            operationId: ctx.interaction.id,
          });
          return ctx.reply(tradeAlert(ctx, 'sell', result, { ephemeral: false }));
        }
        case 'portfolio':
          return ctx.reply(await portfolioView(ctx));
        case 'order': {
          const order = await placeOrder({
            userId: ctx.userId,
            ticker: ctx.str('ticker', true).toUpperCase(),
            side: ctx.str('side', true),
            type: ctx.str('type', true),
            shares: ctx.int('shares', true),
            triggerPrice: ctx.num('price', true),
            operationId: ctx.interaction.id,
          });
          return ctx.reply(
            view(alert('success', ctx.t('stocks:orders.placed', { id: order.id })), { ephemeral: true }),
          );
        }
        case 'orders':
          return ctx.reply(await ordersView(ctx));
        default:
          await ctx.defer();
          return ctx.reply(await marketView(ctx));
      }
    },
    components: sharedComponents,
    modals: sharedModals,
  }),
  defineCommand({
    name: 'gold',
    module: 'stocks',
    guards: { level: 5, feature: 'stocks' },
    async run(ctx) {
      await ctx.defer();
      return ctx.reply(await goldView(ctx));
    },
    components: {
      ...sharedComponents,
      async refine(ctx) {
        const bars = await countItem(null, ctx.userId, 'gold_bar');
        const result = await refineGold({ userId: ctx.userId, bars, operationId: ctx.interaction.id });
        await ctx.defer();
        await ctx.update(await goldView(ctx));
        return ctx.followUp(
          view(alert('success', ctx.t('stocks:gold.refined', { grams: result.grams })), { ephemeral: true }),
        );
      },
    },
    modals: sharedModals,
  }),
];
