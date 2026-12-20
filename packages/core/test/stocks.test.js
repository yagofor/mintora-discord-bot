import { companies, news } from '@mintora/db';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { addItem } from '../src/items/index.js';
import { auditLedger, getUserBalances, post, sys, wallet } from '../src/ledger/index.js';
import { maybeNews, recordCandle, stepCompany, stockTick } from '../src/stocks/engine.js';
import {
  buyShares,
  cancelOrder,
  getCompany,
  matchOrders,
  payDividends,
  placeOrder,
  portfolio,
  quote,
  refineGold,
  sellShares,
  settleIpos,
  startIpo,
  subscribeIpo,
} from '../src/stocks/trading.js';
import { updateUser } from '../src/users/index.js';
import { createRng } from '../src/util/random.js';
import { closeDb, createTestUser, dbAvailable, getDb, resetDatabase } from './helpers.js';

let op = 0;
const nextOp = () => `st-${++op}`;
const investor = async (level = 35) => {
  const user = await createTestUser();
  await updateUser(null, user.id, { level });
  await getDb().transaction((tx) =>
    post(tx, [{ from: sys('treasury'), to: wallet(user.id), amount: 2_000_000n, type: 'test' }]),
  );
  return user;
};

describe('price engine', () => {
  it('stays positive and mean-reverts toward the target', () => {
    const rng = createRng(7);
    let company = { price: 200, fundamental: 100, sentiment: 1, volatility: 0.03, kind: 'stock' };
    for (let i = 0; i < 3000; i++) company = { ...company, ...stepCompany(company, { rng }) };
    expect(company.price).toBeGreaterThan(0);
    expect(company.price).toBeLessThan(200);
  });

  it('gold rises when confidence falls', () => {
    const gold = { price: 900, fundamental: 900, sentiment: 1, volatility: 0.0001, kind: 'commodity' };
    const calm = stepCompany(gold, { confidence: 75, rng: createRng(1) });
    const panic = stepCompany(gold, { confidence: 20, rng: createRng(1) });
    expect(panic.target).toBeGreaterThan(calm.target);
  });
});

describe.skipIf(!dbAvailable())('stock market', () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => closeDb());

  it('buys and sells shares with spread, fees, impact and capital gains tax', async () => {
    const user = await investor();
    const before = await getCompany(null, 'NOVA');
    const bought = await buyShares({ userId: user.id, ticker: 'NOVA', shares: 1000, operationId: nextOp() });
    expect(bought.price).toBeGreaterThan(before.price);
    const after = await getCompany(null, 'NOVA');
    expect(after.floatShares).toBe(before.floatShares - 1000);
    await getDb()
      .update(companies)
      .set({ price: before.price * 1.5 })
      .where(eq(companies.ticker, 'NOVA'));
    const sold = await sellShares({ userId: user.id, ticker: 'NOVA', shares: 1000, operationId: nextOp() });
    expect(sold.profit).toBeGreaterThan(0n);
    expect(sold.tax).toBeGreaterThan(0n);
    expect((await portfolio(null, user.id)).positions).toHaveLength(0);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('caps a single order and charges gold a wider spread', async () => {
    const user = await investor();
    const skyl = await getCompany(null, 'SKYL');
    const maxTrade = Math.floor(skyl.totalShares * 0.02);
    await expect(
      buyShares({ userId: user.id, ticker: 'SKYL', shares: maxTrade + 1, operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'stocks:errors.trade_size' });
    const gold = await getCompany(null, 'GOLD');
    const roundTrip = (company) => quote(company, 10, 'buy').unit / quote(company, 10, 'sell').unit - 1;
    expect(roundTrip({ ...gold, price: 100 })).toBeGreaterThan(roundTrip({ ...skyl, price: 100 }));
  });

  it('market ticks move prices and record candles', async () => {
    const result = await stockTick();
    expect(result.companies).toBeGreaterThan(10);
  });

  it('limit orders escrow funds, fill when triggered and refund on cancel', async () => {
    const user = await investor();
    const nova = await getCompany(null, 'NOVA');
    const order = await placeOrder({
      userId: user.id,
      ticker: 'NOVA',
      side: 'buy',
      type: 'limit',
      shares: 100,
      triggerPrice: nova.price * 1.2,
      operationId: nextOp(),
    });
    expect((await auditLedger()).escrowOk).toBe(true);
    const result = await matchOrders();
    expect(result.filled).toBe(1);
    expect((await portfolio(null, user.id)).positions[0].shares).toBe(100);
    const second = await placeOrder({
      userId: user.id,
      ticker: 'NOVA',
      side: 'buy',
      type: 'limit',
      shares: 10,
      triggerPrice: nova.price * 0.5,
      operationId: nextOp(),
    });
    const walletBefore = (await getUserBalances(null, user.id)).wallet;
    await cancelOrder({ userId: user.id, orderId: second.id });
    expect((await getUserBalances(null, user.id)).wallet).toBe(walletBefore + second.escrow);
    expect(order.id).toBeGreaterThan(0);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('dividends pay shareholders; gold bars refine into grams', async () => {
    const user = await investor();
    await buyShares({ userId: user.id, ticker: 'SKYL', shares: 5000, operationId: nextOp() });
    // record date: shares bought in the last 24 h earn nothing yet
    expect(await payDividends()).toBe(0n);
    await getDb().execute(
      sql`UPDATE stock_trades SET created_at = now() - interval '25 hours' WHERE user_id = ${user.id}`,
    );
    const total = await payDividends();
    expect(total).toBeGreaterThan(0n);
    await getDb().transaction((tx) => addItem(tx, user.id, 'gold_bar', 2));
    const refined = await refineGold({ userId: user.id, bars: 2, operationId: nextOp() });
    expect(refined.grams).toBe(20);
    const gold = (await portfolio(null, user.id)).positions.find((p) => p.ticker === 'GOLD');
    expect(gold.shares).toBe(20);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('IPO: subscribe, allocate and list', async () => {
    const user = await investor();
    const started = await startIpo({ ticker: 'AERO' });
    expect(started.ipo.shares).toBeGreaterThan(0);
    await subscribeIpo({ userId: user.id, ticker: 'AERO', amount: 140_000n, operationId: nextOp() });
    expect((await auditLedger()).ok).toBe(true);
    await getDb()
      .update(companies)
      .set({ ipo: { ...started.ipo, endsAt: new Date(Date.now() - 1000).toISOString() } })
      .where(eq(companies.ticker, 'AERO'));
    expect(await settleIpos()).toBe(1);
    const aero = await getCompany(null, 'AERO');
    expect(aero.listed).toBe(true);
    expect((await portfolio(null, user.id)).positions[0].shares).toBe(1000);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('circuit breaker halts once and does not re-halt when the halt expires', async () => {
    const db = getDb();
    const t0 = new Date('2026-06-01T12:00:00.000Z');
    const calmRng = () => 0.25;
    await recordCandle(db, 'IRPK', 100, 0, new Date(t0.getTime() - 30 * 60_000));
    await db
      .update(companies)
      .set({ price: 120, fundamental: 120, sentiment: 1, haltedUntil: null })
      .where(eq(companies.ticker, 'IRPK'));

    const first = await stockTick({ db, now: t0, rng: calmRng });
    expect(first.halted).toBe(1);
    const haltedRow = await getCompany(db, 'IRPK');
    expect(haltedRow.haltedUntil?.getTime()).toBe(t0.getTime() + 10 * 60_000);

    // During the halt, right after it expires (while the pre-shock candle is
    // still inside the 65 min window), and on subsequent ticks within cooldown,
    // the same historical move must not re-trigger the circuit breaker.
    expect((await stockTick({ db, now: new Date(t0.getTime() + 5 * 60_000), rng: calmRng })).halted).toBe(0);
    expect((await stockTick({ db, now: new Date(t0.getTime() + 11 * 60_000), rng: calmRng })).halted).toBe(0);
    expect((await getCompany(db, 'IRPK')).haltedUntil?.getTime()).toBe(t0.getTime() + 10 * 60_000);
    expect((await stockTick({ db, now: new Date(t0.getTime() + 22 * 60_000), rng: calmRng })).halted).toBe(0);

    const haltNewsAfter = await db
      .select()
      .from(news)
      .where(and(eq(news.ticker, 'IRPK'), eq(news.headlineKey, 'news:stock.halt')));
    expect(haltNewsAfter).toHaveLength(1);

    // After the 60 min halt cooldown passes, a genuine new >15% move from a
    // post-halt candle can halt the stock again.
    const t1 = new Date(t0.getTime() + 75 * 60_000);
    await db
      .update(companies)
      .set({ price: 150, fundamental: 150, sentiment: 1 })
      .where(eq(companies.ticker, 'IRPK'));
    expect((await stockTick({ db, now: t1, rng: calmRng })).halted).toBe(1);
    const allHaltNews = await db
      .select()
      .from(news)
      .where(and(eq(news.ticker, 'IRPK'), eq(news.headlineKey, 'news:stock.halt')));
    expect(allHaltNews).toHaveLength(2);
  });

  it('maybeNews enforces global and per-sector cooldowns and skips halted stocks', async () => {
    const db = getDb();
    const t0 = new Date('2026-06-01T12:00:00.000Z');
    const list = await db.select().from(companies).where(eq(companies.listed, true));

    // Halted stocks are never eligible.
    const allHalted = list.map((company) => ({
      ...company,
      haltedUntil: new Date(t0.getTime() + 10 * 60_000),
    }));
    expect(await maybeNews(db, allHalted, { now: t0, rng: () => 0 })).toBeNull();

    // First sector news succeeds with impact in [0.03, 0.08].
    const first = await maybeNews(db, list, { now: t0, rng: () => 0 });
    expect(first).not.toBeNull();
    expect(first.kind).toBe('sector');
    expect(Math.abs(first.impact)).toBeGreaterThanOrEqual(0.03);
    expect(Math.abs(first.impact)).toBeLessThanOrEqual(0.08);

    // Global 45 min cooldown blocks back-to-back sector news.
    expect(await maybeNews(db, list, { now: new Date(t0.getTime() + 3 * 60_000), rng: () => 0 })).toBeNull();

    // After global cooldown (50 min), another sector can fire while the first
    // sector remains on its 240 min per-sector cooldown.
    const second = await maybeNews(db, list, { now: new Date(t0.getTime() + 50 * 60_000), rng: () => 0 });
    expect(second).not.toBeNull();
    expect(second.sector).not.toBe(first.sector);

    // Same sector is still blocked at 239 min, then eligible again at 240 min.
    const onlyFirstSector = list.filter((company) => company.sector === first.sector);
    expect(
      await maybeNews(db, onlyFirstSector, { now: new Date(t0.getTime() + 239 * 60_000), rng: () => 0 }),
    ).toBeNull();
    const third = await maybeNews(db, onlyFirstSector, {
      now: new Date(t0.getTime() + 240 * 60_000),
      rng: () => 0,
    });
    expect(third).not.toBeNull();
    expect(third.sector).toBe(first.sector);
  });
});
