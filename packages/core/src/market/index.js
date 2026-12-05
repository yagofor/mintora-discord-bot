import { marketHistory, marketState } from '@mintora/db';
import { and, eq, gte, sql } from 'drizzle-orm';
import { JOB_MAP } from '../content/jobs.js';
import { getDb } from '../db.js';
import { AppError, ValidationError } from '../errors.js';
import { payIncome } from '../income/index.js';
import { addItem, allItems, countItem, getItem, removeItem } from '../items/index.js';
import { claimOperation, post, sys, wallet } from '../ledger/index.js';
import { monetarySnapshot, recordActivity } from '../monetary/index.js';
import { incStat } from '../progression/stats.js';
import { setting } from '../settings/index.js';
import { taxLegs } from '../tax/index.js';
import { lockUser } from '../users/index.js';
import { startOfHour } from '../util/time.js';

/**
 * City market (NPC). Prices follow supply and demand:
 *   price = value × CPI/100 × clamp(e^(−elasticity × pressure), min, max)
 * Selling raises pressure (prices fall), buying lowers it. Pressure decays
 * every hour so prices recover. Everything sold goes into the city's
 * warehouse, which is the only stock players can buy from.
 */

export const SELLABLE = new Set(['resource', 'material', 'food']);

export const isSellable = (item) =>
  Boolean(item && SELLABLE.has(item.category) && item.sellValue && item.sellValue > 0n);

/** Units per hour the city absorbs at the base price. */
export function depthOf(item) {
  const value = Math.max(1, Number(item.sellValue ?? 1));
  return Math.max(12, Math.round(1600 / Math.sqrt(value))) * (setting('market').depthMultiplier ?? 1);
}

function decayed(row, now = new Date()) {
  if (!row) return 0;
  const hours = Math.max(0, (now - row.updatedAt) / 3_600_000);
  return row.pressure * setting('market').decayPerHour ** hours;
}

const multiplierAt = (pressure) => {
  const cfg = setting('market');
  return Math.min(cfg.maxMultiplier, Math.max(cfg.minMultiplier, Math.exp(-cfg.elasticity * pressure)));
};

/** Average multiplier when moving `qty` units (integral of the price curve). */
function averageMultiplier(pressure, qty, depth, direction) {
  const steps = Math.min(qty, 50);
  let total = 0;
  for (let i = 0; i < steps; i++) {
    const position = pressure + (direction * ((i + 0.5) * qty)) / steps / depth;
    total += multiplierAt(position);
  }
  return total / steps;
}

async function stateOf(executor, itemKey, { lock = false } = {}) {
  let query = executor.select().from(marketState).where(eq(marketState.itemKey, itemKey));
  if (lock) query = query.for('update');
  const [row] = await query;
  return row ?? null;
}

const cpiFactor = () => monetarySnapshot().cpi / 100;

/** Current unit price and a quote for `qty` units. */
export function quoteFor(item, row, qty, side) {
  const depth = depthOf(item);
  const pressure = decayed(row);
  const base = Number(item.sellValue) * cpiFactor();
  const direction = side === 'sell' ? 1 : -1;
  const avg = averageMultiplier(pressure, Math.max(1, qty), depth, direction);
  const markup = side === 'buy' ? setting('market').buyMarkup : 1;
  const unit = base * multiplierAt(pressure) * markup;
  const total = BigInt(Math.max(side === 'sell' ? 0 : 1, Math.round(base * avg * markup * qty)));
  return { unit, total, multiplier: multiplierAt(pressure), pressure, depth, stock: row?.stock ?? 0 };
}

export async function marketQuote(itemKey, qty = 1, side = 'sell', executor) {
  const db = executor ?? getDb();
  const item = getItem(itemKey);
  if (!isSellable(item)) throw new AppError('work:market.not_tradeable');
  return quoteFor(item, await stateOf(db, itemKey), qty, side);
}

async function writeState(tx, itemKey, row, pressure, stockDelta, sold, bought, price) {
  const now = new Date();
  await tx
    .insert(marketState)
    .values({
      itemKey,
      pressure,
      stock: Math.max(0, stockDelta),
      soldTotal: sold,
      boughtTotal: bought,
      lastPrice: price,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: marketState.itemKey,
      set: {
        pressure,
        stock: sql`GREATEST(0, ${marketState.stock} + ${stockDelta})`,
        soldTotal: sql`${marketState.soldTotal} + ${sold}`,
        boughtTotal: sql`${marketState.boughtTotal} + ${bought}`,
        lastPrice: price,
        updatedAt: now,
      },
    });
  return row;
}

/** Sells items to the city. Payout from the treasury minus the market fee. */
export async function sellToMarket({ userId, itemKey, qty, operationId, guildId }) {
  const item = getItem(itemKey);
  if (!isSellable(item)) throw new AppError('work:market.not_tradeable');
  if (!Number.isInteger(qty) || qty <= 0) throw new ValidationError('errors:invalid_amount');
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'market_sell', userId);
    const user = await lockUser(tx, userId);
    const row = await stateOf(tx, itemKey, { lock: true });
    const quote = quoteFor(item, row, qty, 'sell');
    if (quote.total <= 0n) throw new AppError('work:market.worthless');
    await removeItem(tx, user.id, itemKey, qty);
    const paid = await payIncome(tx, {
      user,
      gross: quote.total,
      type: 'market_sell',
      taxable: false,
      meta: { item: itemKey, qty },
      guildId,
    });
    const feeRate = setting('taxes').marketFee * (JOB_MAP.get(user.jobKey)?.perks?.marketFee ?? 1);
    const fee = (paid.gross * BigInt(Math.round(feeRate * 10_000))) / 10_000n;
    if (fee > 0n)
      await post(tx, taxLegs(wallet(user.id), fee, 'tax_market', { item: itemKey }), { userId: user.id });
    const pressure = decayed(row) + qty / quote.depth;
    await writeState(tx, itemKey, row, pressure, qty, qty, 0, quote.unit);
    await incStat(tx, user.id, 'market_sold', qty);
    await incStat(tx, user.id, 'market_income', Number(paid.gross - fee));
    if (fee > 0n) await incStat(tx, user.id, 'taxes_paid', Number(fee));
    return { item, qty, gross: paid.gross, fee, net: paid.net - fee, capped: paid.capped, unit: quote.unit };
  });
}

/** Sells everything of a category (e.g. all resources; null = every sellable item) at current prices. */
export async function sellAll({ userId, category = 'resource', operationId, guildId }) {
  const { getInventory } = await import('../items/index.js');
  const rows = await getInventory(null, userId);
  const results = [];
  let index = 0;
  for (const row of rows) {
    const item = getItem(row.itemKey);
    if (!isSellable(item) || (category && item.category !== category) || row.instance) continue;
    results.push(
      await sellToMarket({
        userId,
        itemKey: row.itemKey,
        qty: row.quantity,
        operationId: `${operationId}:${index++}`,
        guildId,
      }),
    );
  }
  return results;
}

/** Buys from the city warehouse (only what players sold before). */
export async function buyFromMarket({ userId, itemKey, qty, operationId, guildId }) {
  const item = getItem(itemKey);
  if (!isSellable(item)) throw new AppError('work:market.not_tradeable');
  if (!Number.isInteger(qty) || qty <= 0) throw new ValidationError('errors:invalid_amount');
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'market_buy', userId);
    const user = await lockUser(tx, userId);
    const row = await stateOf(tx, itemKey, { lock: true });
    if (!row || row.stock < qty) throw new AppError('work:market.no_stock', { stock: row?.stock ?? 0 });
    const quote = quoteFor(item, row, qty, 'buy');
    await post(
      tx,
      [
        {
          from: wallet(user.id),
          to: sys('treasury'),
          amount: quote.total,
          type: 'market_buy',
          meta: { item: itemKey, qty },
        },
      ],
      {
        userId: user.id,
        guildId,
      },
    );
    await addItem(tx, user.id, itemKey, qty);
    const pressure = decayed(row) - qty / quote.depth;
    await writeState(tx, itemKey, row, pressure, -qty, 0, qty, quote.unit);
    await recordActivity(tx, { sector: item.data?.sector ?? 'general', spend: quote.total });
    await incStat(tx, user.id, 'market_bought', qty);
    return { item, qty, total: quote.total, unit: quote.unit };
  });
}

/** Market board for a category with 24h trends. */
export async function marketBoard(category, executor) {
  const db = executor ?? getDb();
  const list = allItems().filter((item) => isSellable(item) && (!category || item.category === category));
  const states = await db.select().from(marketState);
  const byKey = new Map(states.map((row) => [row.itemKey, row]));
  const since = new Date(Date.now() - 24 * 3_600_000);
  const past = await db
    .select()
    .from(marketHistory)
    .where(and(gte(marketHistory.bucket, since)));
  const history = new Map();
  for (const row of past.sort((a, b) => a.bucket - b.bucket)) {
    if (!history.has(row.itemKey)) history.set(row.itemKey, []);
    history.get(row.itemKey).push(Number(row.price));
  }
  return list.map((item) => {
    const row = byKey.get(item.key);
    const quote = quoteFor(item, row, 1, 'sell');
    const points = [...(history.get(item.key) ?? []), quote.unit];
    const before = points.length > 1 ? points[0] : null;
    return {
      item,
      unit: quote.unit,
      multiplier: quote.multiplier,
      stock: row?.stock ?? 0,
      change: before ? quote.unit / before - 1 : 0,
      points,
    };
  });
}

/** Worker (hourly): records a price point per item for trends and charts. */
export async function recordMarketHistory(executor) {
  const db = executor ?? getDb();
  const bucket = startOfHour();
  const states = new Map((await db.select().from(marketState)).map((row) => [row.itemKey, row]));
  let count = 0;
  for (const item of allItems().filter(isSellable)) {
    const quote = quoteFor(item, states.get(item.key), 1, 'sell');
    await db
      .insert(marketHistory)
      .values({ itemKey: item.key, bucket, price: quote.unit, volume: 0 })
      .onConflictDoUpdate({
        target: [marketHistory.itemKey, marketHistory.bucket],
        set: { price: quote.unit },
      });
    count++;
  }
  await db.execute(sql`DELETE FROM market_history WHERE bucket < now() - interval '14 days'`);
  return count;
}

/** How many of an item the user has (helper for UIs). */
export const owned = (userId, itemKey) => countItem(null, userId, itemKey);
