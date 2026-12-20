import {
  companies,
  ipoSubscriptions,
  stockCandles,
  stockHoldings,
  stockOrders,
  stockTrades,
  users,
} from '@mintora/db';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { AppError, ValidationError } from '../errors.js';
import { affordable } from '../income/index.js';
import { countItem, removeItem } from '../items/index.js';
import { claimOperation, getBalance, post, sys, wallet } from '../ledger/index.js';
import { price as indexed, monetarySnapshot } from '../monetary/index.js';
import { createNews } from '../news/index.js';
import { notify } from '../ports/notifier.js';
import { isUnlocked } from '../progression/levels.js';
import { incStat } from '../progression/stats.js';
import { setting } from '../settings/index.js';
import { capitalGainsTax, taxLegs } from '../tax/index.js';
import { lockUser, userLocale } from '../users/index.js';
import { recordCandle } from './engine.js';

export const GRAMS_PER_BAR = 10;
const feeOf = (gross) => (gross * BigInt(Math.round(setting('stocks').fee * 10_000))) / 10_000n;

async function lockCompany(tx, ticker) {
  const [row] = await tx.select().from(companies).where(eq(companies.ticker, ticker)).for('update');
  if (!row) throw new AppError('stocks:errors.unknown');
  return row;
}

function assertTradable(company, user, shares) {
  if (!company.listed) throw new AppError('stocks:errors.not_listed');
  // One order may move at most a small slice of the company: big single
  // orders are how price impact gets pumped and dumped between accounts.
  const maxTrade = Math.max(1, Math.floor(company.totalShares * setting('stocks').maxTradeShare));
  if (shares > maxTrade) throw new AppError('stocks:errors.trade_size', { limit: maxTrade });
  if (company.haltedUntil && company.haltedUntil > new Date())
    throw new AppError('stocks:errors.halted', { until: company.haltedUntil });
  const feature = company.kind === 'commodity' ? 'gold' : 'stocks';
  if (!isUnlocked(user, feature))
    throw new AppError('common:level_locked', { level: 5, current: user.level });
}

/** Execution price including spread and average price impact. */
export function executionPrice(company, shares, side) {
  const cfg = setting('stocks');
  const impact = (cfg.impact * shares) / Math.max(1, company.totalShares) / 2;
  // Gold is a store of value, not a day-trading chip: it pays a wider spread.
  const spread = (company.kind === 'commodity' ? cfg.commoditySpread : cfg.spread) / 2;
  return side === 'buy'
    ? company.price * (1 + spread) * (1 + impact)
    : company.price * (1 - spread) * (1 - impact);
}

export function quote(company, shares, side) {
  const unit = executionPrice(company, shares, side);
  const gross = BigInt(Math.max(1, Math.round(unit * shares)));
  const fee = feeOf(gross);
  return { unit, gross, fee, total: side === 'buy' ? gross + fee : gross - fee };
}

async function holdingOf(tx, userId, ticker, lock = false) {
  let query = tx
    .select()
    .from(stockHoldings)
    .where(and(eq(stockHoldings.userId, String(userId)), eq(stockHoldings.ticker, ticker)));
  if (lock) query = query.for('update');
  const [row] = await query;
  return row ?? null;
}

/** Ensures the exchange can pay out; injects treasury liquidity if needed. */
async function ensureExchangeLiquidity(tx, amount) {
  const balance = await getBalance(tx, sys('exchange'));
  if (balance >= amount) return;
  const missing = amount - balance;
  const treasury = await getBalance(tx, sys('treasury'));
  if (treasury < missing * 2n) throw new AppError('stocks:errors.liquidity');
  await post(tx, [
    {
      from: sys('treasury'),
      to: sys('exchange'),
      amount: missing + missing / 10n,
      type: 'exchange_liquidity',
    },
  ]);
}

/**
 * Buys shares (or grams of gold) at the current price + spread + impact.
 * `fromEscrow` is used when executing limit orders.
 */
export async function buyShares({ userId, ticker, shares, operationId, tx: outer, fromEscrow = 0n }) {
  if (!Number.isInteger(shares) || shares <= 0) throw new ValidationError('errors:invalid_amount');
  const run = async (tx) => {
    await claimOperation(tx, operationId, 'stock_buy', userId);
    const user = await lockUser(tx, userId);
    const company = await lockCompany(tx, ticker);
    assertTradable(company, user, shares);
    if (shares > company.floatShares)
      throw new AppError('stocks:errors.float', { available: company.floatShares });
    const holding = await holdingOf(tx, user.id, ticker, true);
    const limit = Math.floor(company.totalShares * setting('stocks').maxPositionShare);
    if ((holding?.shares ?? 0) + shares > limit) throw new AppError('stocks:errors.position', { limit });
    const q = quote(company, shares, 'buy');
    const payer = fromEscrow > 0n ? sys('escrow') : wallet(user.id);
    const legs = [
      { from: payer, to: sys('exchange'), amount: q.gross, type: 'stock_buy', meta: { ticker, shares } },
      ...taxLegs(payer, q.fee, 'stock_fee', { ticker }),
    ];
    if (fromEscrow > q.total)
      legs.push({ from: sys('escrow'), to: wallet(user.id), amount: fromEscrow - q.total, type: 'refund' });
    await post(tx, legs, { userId: user.id });
    const newShares = (holding?.shares ?? 0) + shares;
    const avgCost = ((holding?.shares ?? 0) * (holding?.avgCost ?? 0) + Number(q.gross)) / newShares;
    await tx
      .insert(stockHoldings)
      .values({ userId: user.id, ticker, shares: newShares, avgCost })
      .onConflictDoUpdate({
        target: [stockHoldings.userId, stockHoldings.ticker],
        set: { shares: newShares, avgCost, updatedAt: new Date() },
      });
    const impact = (setting('stocks').impact * shares) / company.totalShares;
    const newPrice = company.price * (1 + impact);
    await tx
      .update(companies)
      .set({ floatShares: company.floatShares - shares, price: newPrice })
      .where(eq(companies.ticker, ticker));
    await tx
      .insert(stockTrades)
      .values({ userId: user.id, ticker, side: 'buy', shares, price: q.unit, gross: q.gross, fee: q.fee });
    await recordCandle(tx, ticker, newPrice, shares);
    // Trades are not output: counting them fed a buy → finance signal →
    // fundamental loop on finance stocks.
    await incStat(tx, user.id, 'stock_trades', 1);
    await incStat(tx, user.id, 'stock_bought', Number(q.gross));
    return { company, shares, ...q, price: newPrice };
  };
  return outer ? run(outer) : getDb().transaction(run);
}

/** Sells shares; capital gains tax applies to realized profit. */
export async function sellShares({ userId, ticker, shares, operationId, tx: outer }) {
  if (!Number.isInteger(shares) || shares <= 0) throw new ValidationError('errors:invalid_amount');
  const run = async (tx) => {
    await claimOperation(tx, operationId, 'stock_sell', userId);
    const user = await lockUser(tx, userId);
    const company = await lockCompany(tx, ticker);
    assertTradable(company, user, shares);
    const holding = await holdingOf(tx, user.id, ticker, true);
    if (!holding || holding.shares < shares)
      throw new AppError('stocks:errors.not_enough', { have: holding?.shares ?? 0 });
    const q = quote(company, shares, 'sell');
    const cost = BigInt(Math.round(holding.avgCost * shares));
    const profit = q.gross - cost;
    const tax = capitalGainsTax(profit);
    await ensureExchangeLiquidity(tx, q.gross);
    await post(
      tx,
      [
        {
          from: sys('exchange'),
          to: wallet(user.id),
          amount: q.gross,
          type: 'stock_sell',
          meta: { ticker, shares },
        },
        ...taxLegs(wallet(user.id), q.fee, 'stock_fee', { ticker }),
        ...taxLegs(wallet(user.id), tax, 'tax_capital_gains', { ticker }),
      ],
      { userId: user.id },
    );
    const remaining = holding.shares - shares;
    if (remaining === 0) {
      await tx
        .delete(stockHoldings)
        .where(and(eq(stockHoldings.userId, user.id), eq(stockHoldings.ticker, ticker)));
    } else {
      await tx
        .update(stockHoldings)
        .set({ shares: remaining, updatedAt: new Date() })
        .where(and(eq(stockHoldings.userId, user.id), eq(stockHoldings.ticker, ticker)));
    }
    const impact = (setting('stocks').impact * shares) / company.totalShares;
    const newPrice = Math.max(0.5, company.price * (1 - impact));
    await tx
      .update(companies)
      .set({ floatShares: company.floatShares + shares, price: newPrice })
      .where(eq(companies.ticker, ticker));
    await tx.insert(stockTrades).values({
      userId: user.id,
      ticker,
      side: 'sell',
      shares,
      price: q.unit,
      gross: q.gross,
      fee: q.fee,
      tax,
      profit,
    });
    await recordCandle(tx, ticker, newPrice, shares);
    await incStat(tx, user.id, 'stock_trades', 1);
    if (profit > 0n) await incStat(tx, user.id, 'stock_profit', Number(profit));
    if (tax > 0n) await incStat(tx, user.id, 'taxes_paid', Number(tax));
    return { company, shares, ...q, profit, tax, net: q.gross - q.fee - tax, price: newPrice };
  };
  return outer ? run(outer) : getDb().transaction(run);
}

/* ───────────────────────────── Portfolio ───────────────────────────── */

export async function portfolio(executor, userId) {
  const db = executor ?? getDb();
  const rows = await db
    .select({ holding: stockHoldings, company: companies })
    .from(stockHoldings)
    .innerJoin(companies, eq(companies.ticker, stockHoldings.ticker))
    .where(eq(stockHoldings.userId, String(userId)));
  let value = 0;
  let cost = 0;
  const positions = rows.map(({ holding, company }) => {
    const positionValue = holding.shares * company.price;
    const positionCost = holding.shares * holding.avgCost;
    value += positionValue;
    cost += positionCost;
    return {
      ...holding,
      company,
      value: positionValue,
      cost: positionCost,
      pnl: positionValue - positionCost,
    };
  });
  return { positions: positions.sort((a, b) => b.value - a.value), value, cost, pnl: value - cost };
}

export async function listCompanies(executor, { kind } = {}) {
  const db = executor ?? getDb();
  const where = kind ? and(eq(companies.kind, kind)) : undefined;
  return db.select().from(companies).where(where).orderBy(companies.ticker);
}

/** Downsamples a series to at most `max` points while preserving endpoints. */
function downsample(values, max) {
  if (values.length <= max) return values;
  if (max < 2) return values.slice(-1);
  const out = [];
  const step = (values.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(values[Math.round(i * step)]);
  return out;
}

/**
 * Stock exchange board: listed stocks (with 24h sparklines, change and halt
 * status) plus open IPOs, fetched in two queries (no N+1).
 */
export async function stockBoard(executor, { hours = 24, maxPoints = 24, now = new Date() } = {}) {
  const db = executor ?? getDb();
  const list = await db.select().from(companies).where(eq(companies.kind, 'stock')).orderBy(companies.ticker);
  const listedCompanies = list.filter((company) => company.listed);
  const ipos = list.filter((company) => !company.listed && company.ipo && !company.ipo.settled);

  const tickers = listedCompanies.map((company) => company.ticker);
  const history = new Map();
  if (tickers.length) {
    const since = new Date(now.getTime() - hours * 3_600_000);
    const rows = await db
      .select({
        ticker: stockCandles.ticker,
        bucket: stockCandles.bucket,
        close: stockCandles.close,
      })
      .from(stockCandles)
      .where(and(inArray(stockCandles.ticker, tickers), gte(stockCandles.bucket, since)))
      .orderBy(stockCandles.ticker, stockCandles.bucket);
    for (const row of rows) {
      if (!history.has(row.ticker)) history.set(row.ticker, []);
      history.get(row.ticker).push(Number(row.close));
    }
  }

  const listed = listedCompanies.map((company) => {
    const series = [...(history.get(company.ticker) ?? [])];
    if (!series.length || series[series.length - 1] !== company.price) series.push(company.price);
    const points = downsample(series, maxPoints);
    const change = company.prevClose > 0 ? company.price / company.prevClose - 1 : 0;
    const halted = Boolean(company.haltedUntil && company.haltedUntil > now);
    return { company, price: company.price, change, points, halted };
  });

  return { listed, ipos };
}

export async function getCompany(executor, ticker) {
  const db = executor ?? getDb();
  const [row] = await db
    .select()
    .from(companies)
    .where(eq(companies.ticker, String(ticker).toUpperCase()));
  return row ?? null;
}

export async function recentTrades(executor, userId, limit = 10) {
  const db = executor ?? getDb();
  return db
    .select()
    .from(stockTrades)
    .where(eq(stockTrades.userId, String(userId)))
    .orderBy(desc(stockTrades.id))
    .limit(limit);
}

/* ───────────────────────────── Orders ───────────────────────────── */

export async function placeOrder({
  userId,
  ticker,
  side,
  type,
  shares,
  triggerPrice,
  days = 3,
  operationId,
}) {
  if (!['buy', 'sell'].includes(side) || !['limit', 'stop'].includes(type))
    throw new ValidationError('errors:invalid_input');
  if (!Number.isInteger(shares) || shares <= 0 || !(triggerPrice > 0))
    throw new ValidationError('errors:invalid_amount');
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'stock_order', userId);
    const user = await lockUser(tx, userId);
    if (!isUnlocked(user, 'limitOrders'))
      throw new AppError('common:level_locked', { level: 30, current: user.level });
    const company = await lockCompany(tx, ticker);
    assertTradable(company, user, shares);
    let escrow = 0n;
    if (side === 'buy') {
      escrow = BigInt(
        Math.ceil(
          triggerPrice * shares * (1 + setting('stocks').fee + setting('stocks').commoditySpread) * 1.05,
        ),
      );
      await post(
        tx,
        [
          {
            from: wallet(user.id),
            to: sys('escrow'),
            amount: escrow,
            type: 'order_escrow',
            meta: { ticker },
          },
        ],
        { userId: user.id },
      );
    } else {
      const holding = await holdingOf(tx, user.id, ticker);
      if (!holding || holding.shares < shares)
        throw new AppError('stocks:errors.not_enough', { have: holding?.shares ?? 0 });
    }
    const [order] = await tx
      .insert(stockOrders)
      .values({
        userId: user.id,
        ticker,
        side,
        type,
        shares,
        triggerPrice,
        escrow,
        expiresAt: new Date(Date.now() + days * 86_400_000),
      })
      .returning();
    return order;
  });
}

async function closeOrder(tx, order, status, filledPrice = null) {
  if (order.escrow > 0n && status !== 'filled') {
    await post(
      tx,
      [
        {
          from: sys('escrow'),
          to: wallet(order.userId),
          amount: order.escrow,
          type: 'refund',
          meta: { order: order.id },
        },
      ],
      {
        userId: order.userId,
      },
    );
  }
  await tx
    .update(stockOrders)
    .set({ status, escrow: 0n, filledAt: status === 'filled' ? new Date() : null, filledPrice })
    .where(eq(stockOrders.id, order.id));
}

export async function cancelOrder({ userId, orderId }) {
  return getDb().transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(stockOrders)
      .where(
        and(
          eq(stockOrders.id, Number(orderId)),
          eq(stockOrders.userId, String(userId)),
          eq(stockOrders.status, 'open'),
        ),
      )
      .for('update');
    if (!order) throw new AppError('errors:not_found');
    await closeOrder(tx, order, 'cancelled');
    return order;
  });
}

export async function openOrders(executor, userId) {
  const db = executor ?? getDb();
  return db
    .select()
    .from(stockOrders)
    .where(and(eq(stockOrders.userId, String(userId)), eq(stockOrders.status, 'open')))
    .orderBy(stockOrders.id);
}

const triggered = (order, price) =>
  (order.side === 'buy' && order.type === 'limit' && price <= order.triggerPrice) ||
  (order.side === 'buy' && order.type === 'stop' && price >= order.triggerPrice) ||
  (order.side === 'sell' && order.type === 'limit' && price >= order.triggerPrice) ||
  (order.side === 'sell' && order.type === 'stop' && price <= order.triggerPrice);

/** Worker (after each tick): executes triggered orders and expires old ones. */
export async function matchOrders({ db = getDb(), now = new Date() } = {}) {
  const open = await db.select().from(stockOrders).where(eq(stockOrders.status, 'open'));
  if (!open.length) return { filled: 0, expired: 0 };
  const prices = new Map(
    (
      await db
        .select()
        .from(companies)
        .where(inArray(companies.ticker, [...new Set(open.map((o) => o.ticker))]))
    ).map((c) => [c.ticker, c]),
  );
  let filled = 0;
  let expired = 0;
  for (const candidate of open) {
    const company = prices.get(candidate.ticker);
    await db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(stockOrders)
        .where(and(eq(stockOrders.id, candidate.id), eq(stockOrders.status, 'open')))
        .for('update');
      if (!order) return;
      if (order.expiresAt <= now) {
        await closeOrder(tx, order, 'expired');
        expired++;
        return;
      }
      if (!company || !triggered(order, company.price)) return;
      try {
        const result =
          order.side === 'buy'
            ? await buyShares({
                userId: order.userId,
                ticker: order.ticker,
                shares: order.shares,
                tx,
                fromEscrow: order.escrow,
              })
            : await sellShares({ userId: order.userId, ticker: order.ticker, shares: order.shares, tx });
        await closeOrder(tx, { ...order, escrow: 0n }, 'filled', result.unit);
        filled++;
      } catch {
        await closeOrder(tx, order, 'cancelled');
      }
    });
  }
  return { filled, expired };
}

/* ───────────────────────────── Dividends ───────────────────────────── */

/** Weekly dividends paid from the treasury to shareholders. */
export async function payDividends({ db = getDb() } = {}) {
  const list = await db
    .select()
    .from(companies)
    .where(and(eq(companies.listed, true), sql`${companies.dividendYield} > 0`));
  let total = 0n;
  for (const company of list) {
    const perShare = (company.price * company.dividendYield) / 52;
    const holders = await db.select().from(stockHoldings).where(eq(stockHoldings.ticker, company.ticker));
    // Record date: only shares held for a full day earn the dividend, so
    // buying right before the fixed payout and selling after earns nothing.
    const recent = await db
      .select({ userId: stockTrades.userId, shares: sql`COALESCE(SUM(${stockTrades.shares}), 0)` })
      .from(stockTrades)
      .where(
        and(
          eq(stockTrades.ticker, company.ticker),
          eq(stockTrades.side, 'buy'),
          sql`${stockTrades.createdAt} > now() - interval '24 hours'`,
        ),
      )
      .groupBy(stockTrades.userId);
    const boughtToday = new Map(recent.map((row) => [row.userId, Number(row.shares)]));
    let paid = 0n;
    for (const holding of holders) {
      const eligible = Math.max(0, holding.shares - (boughtToday.get(holding.userId) ?? 0));
      const gross = BigInt(Math.floor(perShare * eligible));
      if (gross <= 0n) continue;
      paid += await db.transaction(async (tx) => {
        const amount = await affordable(tx, gross, { allowZero: true });
        if (amount <= 0n) return 0n;
        await post(
          tx,
          [
            {
              from: sys('treasury'),
              to: wallet(holding.userId),
              amount,
              type: 'dividend',
              meta: { ticker: company.ticker },
            },
          ],
          {
            userId: holding.userId,
          },
        );
        await incStat(tx, holding.userId, 'dividends', Number(amount));
        return amount;
      });
    }
    if (paid > 0n) {
      total += paid;
      await createNews(db, {
        kind: 'stock',
        headlineKey: 'news:dividend',
        params: { name: company.name, amount: paid },
        data: {
          name: company.name,
          ticker: company.ticker,
          perShare,
          holders: holders.length,
          yield: company.dividendYield,
          price: company.price,
        },
        ticker: company.ticker,
        ttlHours: 24,
      });
    }
  }
  return total;
}

/** Sweeps excess exchange profits back to the treasury (daily). */
export async function sweepExchange({ db = getDb() } = {}) {
  return db.transaction(async (tx) => {
    const balance = await getBalance(tx, sys('exchange'));
    const supply = monetarySnapshot().totalSupply ?? 0n;
    const target = (supply * 3n) / 100n;
    if (balance <= target) return 0n;
    const excess = balance - target;
    await post(tx, [{ from: sys('exchange'), to: sys('treasury'), amount: excess, type: 'exchange_sweep' }]);
    return excess;
  });
}

/* ───────────────────────────── Gold ───────────────────────────── */

/** Refines gold bars into tradeable grams (new gold enters the market). */
export async function refineGold({ userId, bars, operationId }) {
  if (!Number.isInteger(bars) || bars <= 0) throw new ValidationError('errors:invalid_amount');
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'gold_refine', userId);
    const user = await lockUser(tx, userId);
    if (!isUnlocked(user, 'gold'))
      throw new AppError('common:level_locked', { level: 5, current: user.level });
    const have = await countItem(tx, user.id, 'gold_bar');
    if (have < bars) throw new AppError('errors:not_enough_items', { have, item: 'gold_bar' });
    await removeItem(tx, user.id, 'gold_bar', bars);
    const grams = bars * GRAMS_PER_BAR;
    const holding = await holdingOf(tx, user.id, 'GOLD', true);
    const company = await lockCompany(tx, 'GOLD');
    const newShares = (holding?.shares ?? 0) + grams;
    const avgCost =
      ((holding?.shares ?? 0) * (holding?.avgCost ?? 0) + grams * company.price * 0.5) / newShares;
    await tx
      .insert(stockHoldings)
      .values({ userId: user.id, ticker: 'GOLD', shares: newShares, avgCost })
      .onConflictDoUpdate({
        target: [stockHoldings.userId, stockHoldings.ticker],
        set: { shares: newShares, avgCost },
      });
    await tx
      .update(companies)
      .set({ totalShares: company.totalShares + grams })
      .where(eq(companies.ticker, 'GOLD'));
    await incStat(tx, user.id, 'gold_refined', grams);
    return { grams, value: grams * company.price };
  });
}

/* ───────────────────────────── IPO ───────────────────────────── */

/** Starts an IPO for an unlisted company (worker / admin). */
export async function startIpo({ db = getDb(), ticker } = {}) {
  const [company] = ticker
    ? await db.select().from(companies).where(eq(companies.ticker, ticker))
    : await db
        .select()
        .from(companies)
        .where(and(eq(companies.listed, false), sql`${companies.ipo} IS NULL`))
        .limit(1);
  if (!company) return null;
  const ipo = {
    price: company.price,
    shares: Math.floor(company.totalShares * 0.5),
    endsAt: new Date(Date.now() + 24 * 3_600_000).toISOString(),
  };
  await db.update(companies).set({ ipo }).where(eq(companies.ticker, company.ticker));
  await createNews(db, {
    kind: 'ipo',
    headlineKey: 'news:ipo',
    params: { name: company.name, price: indexed(company.price) },
    data: {
      name: company.name,
      ticker: company.ticker,
      sector: company.sector,
      price: company.price,
      shares: ipo.shares,
      endsAt: ipo.endsAt,
    },
    importance: 2,
    ticker: company.ticker,
    ttlHours: 24,
  });
  return { company, ipo };
}

export async function subscribeIpo({ userId, ticker, amount, operationId }) {
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'ipo', userId);
    const user = await lockUser(tx, userId);
    if (!isUnlocked(user, 'stocks'))
      throw new AppError('common:level_locked', { level: 5, current: user.level });
    const company = await lockCompany(tx, ticker);
    if (!company.ipo || company.listed || new Date(company.ipo.endsAt) <= new Date())
      throw new AppError('stocks:errors.no_ipo');
    await post(
      tx,
      [{ from: wallet(user.id), to: sys('escrow'), amount, type: 'ipo_escrow', meta: { ticker } }],
      { userId: user.id },
    );
    await tx
      .insert(ipoSubscriptions)
      .values({ ticker, userId: user.id, amount })
      .onConflictDoUpdate({
        target: [ipoSubscriptions.ticker, ipoSubscriptions.userId],
        set: { amount: sql`${ipoSubscriptions.amount} + ${amount}` },
      });
    return { company, amount };
  });
}

/** Worker: closes finished IPOs, allocates pro-rata and lists the company. */
export async function settleIpos({ db = getDb() } = {}) {
  const list = await db
    .select()
    .from(companies)
    .where(and(eq(companies.listed, false), sql`${companies.ipo} IS NOT NULL`));
  let settled = 0;
  for (const company of list) {
    if (new Date(company.ipo.endsAt) > new Date()) continue;
    await db.transaction(async (tx) => {
      const subs = await tx
        .select()
        .from(ipoSubscriptions)
        .where(eq(ipoSubscriptions.ticker, company.ticker));
      const demand = subs.reduce((sum, sub) => sum + Number(sub.amount) / company.ipo.price, 0);
      const ratio = demand > company.ipo.shares ? company.ipo.shares / demand : 1;
      let sold = 0;
      for (const sub of subs) {
        const shares = Math.floor((Number(sub.amount) / company.ipo.price) * ratio);
        const cost = BigInt(Math.round(shares * company.ipo.price));
        const refund = sub.amount - cost;
        const legs = [];
        if (cost > 0n)
          legs.push({
            from: sys('escrow'),
            to: sys('exchange'),
            amount: cost,
            type: 'ipo_allocation',
            meta: { ticker: company.ticker },
          });
        if (refund > 0n)
          legs.push({
            from: sys('escrow'),
            to: wallet(sub.userId),
            amount: refund,
            type: 'refund',
            meta: { ticker: company.ticker },
          });
        if (legs.length) await post(tx, legs, { userId: sub.userId });
        if (shares > 0) {
          await tx
            .insert(stockHoldings)
            .values({ userId: sub.userId, ticker: company.ticker, shares, avgCost: company.ipo.price })
            .onConflictDoUpdate({
              target: [stockHoldings.userId, stockHoldings.ticker],
              set: { shares: sql`${stockHoldings.shares} + ${shares}` },
            });
        }
        await tx
          .update(ipoSubscriptions)
          .set({ allocated: shares, refunded: refund })
          .where(and(eq(ipoSubscriptions.ticker, company.ticker), eq(ipoSubscriptions.userId, sub.userId)));
        sold += shares;
        const [user] = await tx.select().from(users).where(eq(users.id, sub.userId));
        await notify('ipo_allocated', {
          userId: sub.userId,
          locale: userLocale(user),
          ticker: company.ticker,
          name: company.name,
          shares,
          refund,
        });
      }
      await tx
        .update(companies)
        .set({
          listed: true,
          floatShares: company.floatShares - sold,
          ipo: { ...company.ipo, settled: true, sold },
        })
        .where(eq(companies.ticker, company.ticker));
    });
    settled++;
  }
  return settled;
}
