import { companies, econActivity, stockCandles } from '@mintora/db';
import { and, eq, gte, sql } from 'drizzle-orm';
import { SECTOR_TICKERS } from '../content/companies.js';
import { getDb } from '../db.js';
import { monetarySnapshot } from '../monetary/index.js';
import { PHASE_MULTIPLIERS } from '../monetary/model.js';
import { createNews, recentNews } from '../news/index.js';
import { setting } from '../settings/index.js';
import { gaussian, random } from '../util/random.js';

/**
 * Stock price engine (worker, every minute).
 *
 *   fundamental ← drifts with the real activity of the company's sector
 *   target      = fundamental × sentiment × CPI/100 (× confidence for gold)
 *   price       ← mean-reverts toward target + GBM noise (daily vol)
 *
 * Sentiment decays back to 1 and is pushed by news shocks, money printing
 * and the business cycle. Order flow moves prices at trade time.
 */

const TICKS_PER_DAY = 1440;
const REVERSION = 0.02;

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

/** Sector activity in the last hour relative to its 24h average. */
async function sectorSignals(db) {
  const rows = await db
    .select({
      sector: econActivity.sector,
      recent: sql`SUM(CASE WHEN ${econActivity.bucket} >= now() - interval '1 hour' THEN ${econActivity.output} ELSE 0 END)`,
      daily: sql`SUM(${econActivity.output})`,
      samples: sql`SUM(${econActivity.count})`,
    })
    .from(econActivity)
    .where(gte(econActivity.bucket, new Date(Date.now() - 24 * 3_600_000)))
    .groupBy(econActivity.sector);
  const signals = {};
  const minSamples = setting('stocks').signalMinSamples ?? 30;
  for (const row of rows) {
    // On a quiet server a couple of players working after a silent hour would
    // read as a +200 % sector boom and permanently lift its fundamental.
    if (Number(row.samples ?? 0) < minSamples) continue;
    const daily = Number(row.daily ?? 0) / 24;
    const recent = Number(row.recent ?? 0);
    if (daily > 0) signals[row.sector] = clamp(recent / daily - 1, -0.8, 2);
  }
  return signals;
}

/** Applies one simulation step to a company row (pure, testable). */
export function stepCompany(
  company,
  { signal = 0, cpi = 100, confidence = 75, phase = 'stable', rng = random } = {},
) {
  const sigma = company.volatility / Math.sqrt(TICKS_PER_DAY);
  const isGold = company.kind === 'commodity';
  // Gold's fundamental is fixed; the cycle reaches it through confidence below.
  const phaseDrift = ((PHASE_MULTIPLIERS[phase] ?? 1) - 1) * 0.0005;
  const fundamental = isGold
    ? company.fundamental
    : company.fundamental * (1 + 0.0004 * signal + phaseDrift + gaussian(rng) * sigma * 0.2);
  const sentiment = 1 + (company.sentiment - 1) * 0.997;
  const confidenceFactor = isGold ? 1 + (75 - confidence) / 150 : 1;
  const target = fundamental * sentiment * (cpi / 100) * confidenceFactor;
  const reverted = company.price + (target - company.price) * REVERSION;
  const price = Math.max(0.5, reverted * Math.exp(gaussian(rng) * sigma - (sigma * sigma) / 2));
  return { fundamental, sentiment, price, target };
}

function bucketOf(date, minutes = 5) {
  const d = new Date(date);
  d.setUTCSeconds(0, 0);
  d.setUTCMinutes(Math.floor(d.getUTCMinutes() / minutes) * minutes);
  return d;
}

/** Updates the 5-minute candle of a ticker. */
export async function recordCandle(executor, ticker, price, volume = 0, at = new Date()) {
  const db = executor ?? getDb();
  const bucket = bucketOf(at);
  await db
    .insert(stockCandles)
    .values({ ticker, bucket, open: price, high: price, low: price, close: price, volume })
    .onConflictDoUpdate({
      target: [stockCandles.ticker, stockCandles.bucket],
      set: {
        high: sql`GREATEST(${stockCandles.high}, ${price})`,
        low: sql`LEAST(${stockCandles.low}, ${price})`,
        close: price,
        volume: sql`${stockCandles.volume} + ${volume}`,
      },
    });
}

/** Random sector news with global and per-sector cooldowns. */
export async function maybeNews(db, list, { now = new Date(), rng = random } = {}) {
  const cfg = setting('stocks');
  const chance = cfg.sectorNewsChance ?? 1 / 60;
  if (rng() >= chance) return null;
  const stocks = list.filter(
    (company) =>
      company.kind === 'stock' && company.listed && (!company.haltedUntil || company.haltedUntil <= now),
  );
  if (!stocks.length) return null;
  const globalCooldownMin = cfg.sectorNewsGlobalCooldownMinutes ?? 45;
  const sectorCooldownMin = cfg.sectorNewsSectorCooldownMinutes ?? 240;
  const lookbackMin = Math.max(globalCooldownMin, sectorCooldownMin);
  const recent =
    lookbackMin > 0
      ? await recentNews(db, {
          kind: 'sector',
          since: new Date(now.getTime() - lookbackMin * 60_000),
        })
      : [];
  const globalCutoff = now.getTime() - globalCooldownMin * 60_000;
  if (globalCooldownMin > 0 && recent.some((item) => item.createdAt.getTime() > globalCutoff)) {
    return null;
  }
  const sectorCutoff = now.getTime() - sectorCooldownMin * 60_000;
  const blockedSectors = new Set(
    sectorCooldownMin > 0
      ? recent
          .filter((item) => item.sector && item.createdAt.getTime() > sectorCutoff)
          .map((item) => item.sector)
      : [],
  );
  const eligible = stocks.filter((company) => !blockedSectors.has(company.sector));
  if (!eligible.length) return null;
  const sectors = [...new Set(eligible.map((company) => company.sector))];
  const chosenSector = sectors[Math.floor(rng() * sectors.length)];
  const sectorStocks = eligible.filter((company) => company.sector === chosenSector);
  const company = sectorStocks[Math.floor(rng() * sectorStocks.length)];
  const good = rng() < 0.5;
  const impact = (good ? 1 : -1) * (0.03 + rng() * 0.05);
  // The news is priced in at once and permanently (fundamental + price, in the
  // same transaction as the headline). Writing it to sentiment only let traders
  // read /news, buy, and ride the slow mean reversion for a predictable profit.
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(companies)
      .set({
        fundamental: sql`${companies.fundamental} * ${1 + impact}`,
        price: sql`GREATEST(0.5, ${companies.price} * ${1 + impact})`,
      })
      .where(eq(companies.ticker, company.ticker))
      .returning({ price: companies.price });
    await recordCandle(tx, company.ticker, row.price, 0, now);
    return createNews(tx, {
      kind: 'sector',
      headlineKey: `news:sector.${good ? 'good' : 'bad'}.${company.sector}`,
      params: { name: company.name },
      data: {
        name: company.name,
        ticker: company.ticker,
        sector: company.sector,
        impact,
        price: row.price,
      },
      sector: company.sector,
      ticker: company.ticker,
      impact,
      ttlHours: 12,
      now,
    });
  });
}

/** One market tick for every listed company. */
export async function stockTick({ db = getDb(), now = new Date(), rng = random } = {}) {
  const list = await db.select().from(companies).where(eq(companies.listed, true));
  const signals = await sectorSignals(db);
  const state = monetarySnapshot();
  const cfg = setting('stocks');
  const haltCooldownMs = (cfg.haltCooldownMinutes ?? 60) * 60_000;
  const halted = [];
  for (const company of list) {
    if (company.haltedUntil && company.haltedUntil > now) continue;
    const ticker = SECTOR_TICKERS[company.sector] === company.ticker ? company.sector : null;
    const next = stepCompany(company, {
      signal: ticker ? (signals[company.sector] ?? 0) : 0,
      cpi: state.cpi,
      confidence: state.confidence,
      phase: state.phase,
      rng,
    });
    // circuit breaker vs. the price one hour ago, anchored after any previous halt
    const inHaltCooldown =
      Boolean(company.haltedUntil) && now.getTime() - company.haltedUntil.getTime() < haltCooldownMs;
    let hourAgo = null;
    if (!inHaltCooldown && company.kind === 'stock') {
      const windowStart = new Date(now.getTime() - 65 * 60_000);
      const since =
        company.haltedUntil && company.haltedUntil > windowStart ? company.haltedUntil : windowStart;
      [hourAgo] = await db
        .select({ close: stockCandles.close })
        .from(stockCandles)
        .where(and(eq(stockCandles.ticker, company.ticker), gte(stockCandles.bucket, since)))
        .orderBy(stockCandles.bucket)
        .limit(1);
    }
    let haltedUntil = company.haltedUntil;
    const tripped = Boolean(hourAgo && Math.abs(next.price / hourAgo.close - 1) > cfg.circuitBreaker);
    const recentHalt =
      tripped &&
      haltCooldownMs > 0 &&
      (
        await recentNews(db, {
          kind: 'stock',
          headlineKey: 'news:stock.halt',
          ticker: company.ticker,
          since: new Date(now.getTime() - haltCooldownMs),
        })
      ).some((item) => now.getTime() - item.createdAt.getTime() < haltCooldownMs);
    if (tripped && !recentHalt) {
      haltedUntil = new Date(now.getTime() + cfg.haltMinutes * 60_000);
      company.haltedUntil = haltedUntil;
      halted.push(company);
      await createNews(db, {
        kind: 'stock',
        headlineKey: 'news:stock.halt',
        params: { name: company.name, pct: Math.abs(next.price / hourAgo.close - 1) * 100 },
        data: {
          name: company.name,
          ticker: company.ticker,
          from: hourAgo.close,
          to: next.price,
          move: next.price / hourAgo.close - 1,
          haltMinutes: cfg.haltMinutes,
        },
        importance: 2,
        ticker: company.ticker,
        ttlHours: 6,
        now,
      });
    }
    await db
      .update(companies)
      .set({
        price: next.price,
        fundamental: next.fundamental,
        sentiment: next.sentiment,
        haltedUntil,
        updatedAt: now,
      })
      .where(eq(companies.ticker, company.ticker));
    await recordCandle(db, company.ticker, next.price, 0, now);
  }
  await maybeNews(db, list, { now, rng });
  return { companies: list.length, halted: halted.length };
}

/** Daily: remember the previous close for daily change figures. */
export async function rollDailyClose({ db = getDb() } = {}) {
  await db.execute(sql`UPDATE ${companies} SET prev_close = price, day_open = price`);
}

/** Candles for charts (last `hours`). */
export async function candles(executor, ticker, hours = 24) {
  const db = executor ?? getDb();
  return db
    .select()
    .from(stockCandles)
    .where(
      and(
        eq(stockCandles.ticker, ticker),
        gte(stockCandles.bucket, new Date(Date.now() - hours * 3_600_000)),
      ),
    )
    .orderBy(stockCandles.bucket);
}

export async function purgeCandles({ db = getDb() } = {}) {
  await db.execute(sql`DELETE FROM stock_candles WHERE bucket < now() - interval '30 days'`);
}
