import {
  companies,
  econActivity,
  economySnapshots,
  monetaryProposals,
  monetaryState,
  supplyEvents,
  users,
} from '@mintora/db';
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { audit } from '../audit/index.js';
import { getDb, one, withTx } from '../db.js';
import { EFFECTS, effectMultiplier } from '../effects/index.js';
import { AppError } from '../errors.js';
import { getBalance, post, sys } from '../ledger/index.js';
import { createNews } from '../news/index.js';
import { setting } from '../settings/index.js';
import { niceRound, toBig } from '../util/money.js';
import { DAY, HOUR, startOfHour } from '../util/time.js';
import * as model from './model.js';

export * as monetaryModel from './model.js';
export { PHASE_ICONS, PHASE_MULTIPLIERS, PHASES } from './model.js';

/* ───────────────────────────── State cache ───────────────────────────── */

let cache = null;
let cacheAt = 0;
let refreshTimer;

function shape(row, treasury) {
  const cfg = setting('monetary');
  const reserveHealth = model.healthFactor(treasury, row.totalSupply, cfg);
  // Treasury health stays the austerity guard; the liquidity gap (players'
  // money vs. what the active population should hold) steers rewards inside it.
  const liquidity =
    cfg.moneyDefinition === 'players' && cfg.money
      ? model.liquidityFactor(
          { money: row.moneyEma, perCapitaMoney: row.perCapitaMoney, activeEma: row.activeEma, cpi: row.cpi },
          cfg,
        )
      : 1;
  return {
    ...row,
    treasury,
    reserve: model.reserveRatio(treasury, row.totalSupply),
    liquidity,
    health: model.clamp(reserveHealth * liquidity, cfg.healthMin, cfg.healthMax),
  };
}

/** Loads the monetary state (plus treasury balance) and refreshes the cache. */
export async function refreshMonetary(executor) {
  const db = executor ?? getDb();
  const [row] = await db.select().from(monetaryState).where(eq(monetaryState.id, 1));
  if (!row) return null;
  const treasury = await getBalance(db, sys('treasury'));
  cache = shape(row, treasury);
  cacheAt = Date.now();
  return cache;
}

/** Cached state for synchronous price formatting. */
export function monetarySnapshot() {
  if (!cache || Date.now() - cacheAt > 20_000) refreshMonetary().catch(() => {});
  return (
    cache ?? {
      cpi: 100,
      wageIndex: 100,
      policyRate: setting('monetary').neutralRate,
      confidence: 75,
      phase: 'stable',
      totalSupply: 0n,
      treasury: 0n,
      reserve: 1,
      health: 1,
    }
  );
}

export async function getMonetaryState(executor, { fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cacheAt < 15_000) return cache;
  return refreshMonetary(executor);
}

/** Keeps the cache warm in long running processes. */
export function startMonetaryRefresh(intervalMs = 15_000) {
  if (refreshTimer) return;
  refreshMonetary().catch(() => {});
  refreshTimer = setInterval(() => refreshMonetary().catch(() => {}), intervalMs);
  refreshTimer.unref?.();
}

export function stopMonetaryRefresh() {
  clearInterval(refreshTimer);
  refreshTimer = undefined;
}

export function __setMonetaryForTests(state) {
  cache = state
    ? shape(
        { wageIndex: 100, policyRate: 0.2, confidence: 75, phase: 'stable', ...state },
        state.treasury ?? 0n,
      )
    : null;
  cacheAt = Date.now();
}

/* ───────────────────────────── Prices & wages ───────────────────────────── */

/** Current nominal price of something that costs `base` at CPI 100. */
export function price(base, { round = true } = {}) {
  const { cpi } = monetarySnapshot();
  const value = Number(base) * (cpi / 100);
  return BigInt(round ? niceRound(value) : Math.max(1, Math.round(value)));
}

/** Nominal → real (CPI 100) conversion, e.g. for tax brackets. */
export const real = (nominal) => Number(nominal) / (monetarySnapshot().cpi / 100);

/** Combined multiplier applied to every treasury-funded wage or reward. */
export function wageMultiplier({ includeEffects = true } = {}) {
  const state = monetarySnapshot();
  const phase = model.PHASE_MULTIPLIERS[state.phase] ?? 1;
  const effects = includeEffects ? effectMultiplier(EFFECTS.WORK_BONUS) : 1;
  return (state.wageIndex / 100) * state.health * phase * effects;
}

/** Nominal wage for a base (real) amount. */
export const wage = (base, options) =>
  BigInt(Math.max(1, Math.round(Number(base) * wageMultiplier(options))));

/** Treasury-funded reward that ignores the business cycle but respects health & price level. */
export function reward(base) {
  const state = monetarySnapshot();
  return BigInt(Math.max(1, Math.round(Number(base) * (state.wageIndex / 100) * state.health)));
}

/** Policy-linked bank rates (%/day). */
export function bankRates() {
  const state = monetarySnapshot();
  const bankCfg = setting('bank');
  const loanCfg = setting('loans');
  // Deposit interest is paid by the treasury into players' money, so letting it
  // climb with inflation printed more money exactly when prices were rising.
  // Tightening works through loans (interest flows back to the treasury);
  // deposits are capped at the neutral rate.
  const depositPolicy = Math.min(state.policyRate, setting('monetary').neutralRate);
  return {
    policy: state.policyRate,
    deposit: Math.max(0, depositPolicy - bankCfg.depositSpread),
    loanBase: state.policyRate + loanCfg.spread,
  };
}

/**
 * Real deposit return (%/day): deposit rate minus the daily pace of the last
 * week's CPI inflation. Answers "does saving in the bank keep my money's value?".
 */
export async function realDepositRate(executor) {
  const db = executor ?? getDb();
  const [row] = await db
    .select({ inflation7d: economySnapshots.inflation7d })
    .from(economySnapshots)
    .orderBy(desc(economySnapshots.takenAt))
    .limit(1);
  const inflationDaily = ((row?.inflation7d ?? 0) * 100) / 7;
  return { deposit: bankRates().deposit, inflationDaily, real: bankRates().deposit - inflationDaily };
}

/* ───────────────────────────── Activity tracking ───────────────────────────── */

/**
 * Records spending (nominal) and real output for the demand factor and GDP.
 * Called by services after productive or consumptive actions.
 */
export async function recordActivity(executor, { sector = 'general', spend = 0n, output = 0 }) {
  const db = executor ?? getDb();
  const bucket = startOfHour();
  const spendValue = toBig(spend);
  const outputValue = Math.max(0, Math.round(output));
  if (spendValue <= 0n && outputValue <= 0) return;
  // Plain inserts (no upsert on a shared hourly row): money transactions that
  // also record activity never wait on each other here.
  await db.insert(econActivity).values(
    (sector === 'all' ? ['all'] : ['all', sector]).map((name) => ({
      bucket,
      sector: name,
      spend: spendValue,
      output: outputValue,
      count: 1,
    })),
  );
}

/** Drops activity rows older than the longest window the model reads (two weeks + a day). */
export async function purgeActivity(db = getDb()) {
  await db.execute(sql`DELETE FROM ${econActivity} WHERE bucket < now() - interval '15 days'`);
}

/* ───────────────────────────── Minting & burning ───────────────────────────── */

async function lockState(tx) {
  const [row] = await tx.select().from(monetaryState).where(eq(monetaryState.id, 1)).for('update');
  if (!row) throw new Error('Monetary state not initialised — run the genesis seed first');
  return row;
}

/** Preview of the consequences of printing money (no side effects). */
export async function previewMint(amount, executor) {
  const state = await getMonetaryState(executor, { fresh: true });
  return model.previewMint(state, toBig(amount), setting('monetary'));
}

/**
 * Prints new money. Every mint is public, recorded and has consequences:
 * an immediate CPI shock, lower confidence, a stock market sell-off and news.
 * `kind = 'expansion'` (population growth) skips the shock because the
 * reference supply grew by the same amount.
 */
export async function mint({
  amount,
  reason = '',
  actorId = null,
  kind = 'mint',
  to = sys('treasury'),
  source = 'bot',
  tx,
}) {
  const value = toBig(amount);
  if (value <= 0n) throw new AppError('errors.invalid_amount');
  const cfg = setting('monetary');
  const result = await withTx(tx, async (trx) => {
    const state = await lockState(trx);
    const preview = model.previewMint(state, value, cfg);
    await post(trx, [{ from: null, to, amount: value, type: 'mint', meta: { reason, kind } }], { actorId });
    const neutral = kind === 'expansion' || kind === 'genesis';
    const patch = neutral ? {} : { cpi: preview.cpiImmediate, confidence: preview.confidenceAfter };
    await trx
      .update(monetaryState)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(monetaryState.id, 1));
    const [event] = await trx
      .insert(supplyEvents)
      .values({
        kind,
        amount: value,
        reason,
        actorId,
        supplyBefore: state.totalSupply,
        supplyAfter: state.totalSupply + value,
        cpiBefore: state.cpi,
        cpiAfter: neutral ? state.cpi : preview.cpiImmediate,
        meta: {
          source,
          preview: {
            inflationEstimate: preview.inflationEstimate,
            confidenceAfter: preview.confidenceAfter,
            policyRateAfter: preview.policyRateAfter,
          },
        },
      })
      .returning();
    if (!neutral) {
      const shock = Math.min(0.25, preview.ratioOfSupply * 1.5);
      await trx.execute(
        sql`UPDATE ${companies} SET sentiment = GREATEST(0.4, sentiment * ${1 - shock}) WHERE kind = 'stock'`,
      );
      await trx.execute(
        sql`UPDATE ${companies} SET sentiment = LEAST(2.5, sentiment * ${1 + shock * 1.2}) WHERE kind = 'commodity'`,
      );
      await createNews(trx, {
        kind: 'mint',
        headlineKey: 'news.mint',
        params: {
          amount: value,
          pct: preview.ratioOfSupply * 100,
          inflation: preview.inflationEstimate * 100,
        },
        data: {
          reason,
          supplyBefore: state.totalSupply,
          supplyAfter: state.totalSupply + value,
          cpiBefore: state.cpi,
          cpiAfter: preview.cpiImmediate,
          cpiLongRun: preview.cpiLongRun,
          confidenceBefore: state.confidence,
          confidenceAfter: preview.confidenceAfter,
          rateBefore: state.policyRate,
          rateAfter: preview.policyRateAfter,
          stockShock: shock,
          goldChange: preview.goldPriceChange,
        },
        importance: 3,
        impact: -shock,
        ttlHours: 72,
      });
    } else if (kind === 'expansion') {
      await createNews(trx, {
        kind: 'expansion',
        headlineKey: 'news.expansion',
        params: { amount: value },
        data: {
          supplyBefore: state.totalSupply,
          supplyAfter: state.totalSupply + value,
          referenceSupply: state.referenceSupply,
          cpi: state.cpi,
          pct: (Number(value) / Math.max(1, Number(state.totalSupply))) * 100,
        },
        ttlHours: 48,
      });
    }
    await audit(trx, {
      actorId,
      action: `monetary.${kind}`,
      targetType: 'supply',
      after: { amount: value, reason, eventId: event.id },
      reason,
      source,
    });
    return { event, preview };
  });
  await refreshMonetary().catch(() => {});
  return result;
}

/** Destroys money (default: from the treasury). Deflationary and confidence-positive. */
export async function burn({
  amount,
  reason = '',
  actorId = null,
  from = sys('treasury'),
  source = 'bot',
  tx,
}) {
  const value = toBig(amount);
  if (value <= 0n) throw new AppError('errors.invalid_amount');
  const result = await withTx(tx, async (trx) => {
    const state = await lockState(trx);
    await post(trx, [{ from, to: null, amount: value, type: 'burn', meta: { reason } }], { actorId });
    const ratioOfSupply = Number(value) / Math.max(1, Number(state.totalSupply));
    await trx
      .update(monetaryState)
      .set({ confidence: Math.min(100, state.confidence + ratioOfSupply * 50), updatedAt: new Date() })
      .where(eq(monetaryState.id, 1));
    const [event] = await trx
      .insert(supplyEvents)
      .values({
        kind: 'burn',
        amount: value,
        reason,
        actorId,
        supplyBefore: state.totalSupply,
        supplyAfter: state.totalSupply - value,
        cpiBefore: state.cpi,
        cpiAfter: state.cpi,
        meta: { source },
      })
      .returning();
    if (ratioOfSupply >= 0.001) {
      await createNews(trx, {
        kind: 'burn',
        headlineKey: 'news.burn',
        params: { amount: value, pct: ratioOfSupply * 100 },
        data: {
          reason,
          supplyBefore: state.totalSupply,
          supplyAfter: state.totalSupply - value,
          confidenceBefore: state.confidence,
          confidenceAfter: Math.min(100, state.confidence + ratioOfSupply * 50),
          cpi: state.cpi,
        },
        importance: ratioOfSupply >= 0.01 ? 3 : 2,
        ttlHours: 48,
      });
    }
    await audit(trx, {
      actorId,
      action: 'monetary.burn',
      targetType: 'supply',
      after: { amount: value, reason, eventId: event.id },
      reason,
      source,
    });
    return { event };
  });
  await refreshMonetary().catch(() => {});
  return result;
}

/* ───────────────────────────── Hourly policy tick ───────────────────────────── */

async function activityWindow(db, from, to) {
  const row = await one(
    db,
    sql`SELECT COALESCE(SUM(spend), 0) AS spend, COALESCE(SUM(output), 0) AS output, COALESCE(SUM(count), 0) AS count
        FROM ${econActivity} WHERE sector = 'all' AND bucket >= ${from} AND bucket < ${to}`,
  );
  return { spend: BigInt(row?.spend ?? 0), output: Number(row?.output ?? 0), count: Number(row?.count ?? 0) };
}

async function cpiAt(db, date) {
  const [row] = await db
    .select({ cpi: economySnapshots.cpi })
    .from(economySnapshots)
    .where(lt(economySnapshots.takenAt, date))
    .orderBy(desc(economySnapshots.takenAt))
    .limit(1);
  if (row) return row.cpi;
  const [first] = await db
    .select({ cpi: economySnapshots.cpi })
    .from(economySnapshots)
    .orderBy(economySnapshots.takenAt)
    .limit(1);
  return first?.cpi ?? null;
}

/**
 * Central bank tick (worker, hourly). Updates CPI, wages, policy rate,
 * confidence and phase, then stores a snapshot for charts.
 */
export async function monetaryTick({ now = new Date(), db = getDb() } = {}) {
  const cfg = setting('monetary');
  return db.transaction(async (tx) => {
    // Never hang: a tick stuck on the state row lock kept the scheduler's
    // "running" flag set and every later hour was silently skipped.
    await tx.execute(sql`SET LOCAL lock_timeout = '15s'`);
    await tx.execute(sql`SET LOCAL statement_timeout = '60s'`);
    const state = await lockState(tx);
    const hours = Math.min(24, Math.max(0.05, (now - (state.lastTickAt ?? new Date(now - HOUR))) / HOUR));

    const lastHour = await activityWindow(tx, new Date(now - HOUR), now);
    const week = await activityWindow(tx, new Date(now - 7 * DAY), now);
    const prevWeek = await activityWindow(tx, new Date(now - 14 * DAY), new Date(now - 7 * DAY));
    const ratioNow = lastHour.output > 0 ? Number(lastHour.spend) / lastHour.output : null;
    const demandShort =
      ratioNow === null ? state.demandShort : model.emaStep(state.demandShort, ratioNow, hours, 24);
    const demandLong =
      ratioNow === null ? state.demandLong : model.emaStep(state.demandLong, ratioNow, hours, 24 * 14);

    const active = await one(
      tx,
      sql`SELECT COUNT(*) FILTER (WHERE last_active_at > ${new Date(now - DAY)}) AS d1,
                 COUNT(*) FILTER (WHERE last_active_at > ${new Date(now - 7 * DAY)}) AS d7,
                 COUNT(*) AS total FROM ${users}`,
    );
    const active7d = Number(active?.d7 ?? 0);
    const reference = model.referenceSupply(state.genesisSupply, active7d, cfg);
    const referenceSupply = reference > state.referenceSupply ? reference : state.referenceSupply;

    // Players' money: wallets + banks + locked term deposits of players who
    // were active this week. Money parked in dormant accounts does not chase
    // goods, so it must not move prices (a windfall paid to players who never
    // came back pushed the CPI up for everyone).
    const held = await one(
      tx,
      sql`SELECT COALESCE(SUM(a.balance), 0) AS total FROM accounts a
          LEFT JOIN ${users} u ON a.owner_type = 'user' AND u.id = a.owner_id
          WHERE (a.owner_type = 'user' AND u.last_active_at > ${new Date(now - 7 * DAY)})
             OR (a.owner_type = 'system' AND a.owner_id = 'deposits')`,
    );
    const moneyNow = Number(held?.total ?? 0);
    const usePlayers = cfg.moneyDefinition === 'players' && cfg.money;
    const moneyEma = model.emaStep(state.moneyEma, moneyNow, hours, cfg.money?.halfLifeHours ?? 24);
    const activeEma = model.emaStep(state.activeEma, active7d, hours, 24 * 7);
    // Adaptive reference: real money per player may grow organically (levels,
    // progression) up to a daily cap without counting as inflation; faster
    // growth — printing, windfalls — is what moves prices.
    const perCapitaMoney = usePlayers
      ? model.stepPerCapita(
          state.perCapitaMoney,
          model.calibratePerCapita(moneyEma, activeEma, state.cpi, cfg),
          hours,
          cfg,
        )
      : state.perCapitaMoney;

    const target =
      usePlayers && perCapitaMoney
        ? model.targetCpi(
            {
              // Below the floor the money term is neutral, not deflationary.
              money: Math.max(moneyEma, model.floorMoney(activeEma, state.cpi, cfg)),
              referenceMoney: model.referenceMoney(perCapitaMoney, activeEma, cfg),
              demandShort,
              demandLong,
            },
            cfg,
          )
        : model.targetCpi({ totalSupply: state.totalSupply, referenceSupply, demandShort, demandLong }, cfg);
    const cpi = model.stepCpi(state.cpi, target, hours, cfg.cpiDailyCap);
    const wageIndex = model.stepWageIndex(state.wageIndex, cpi, hours);

    const cpiWeekAgo = (await cpiAt(tx, new Date(now - 7 * DAY))) ?? state.cpi;
    const inflation7d = model.inflation(cpi, cpiWeekAgo);
    // Week-over-week growth only means something once a full previous week of
    // activity exists; at launch (or after a purge) the previous week is nearly
    // empty and would read as an enormous boom.
    const history = await one(tx, sql`SELECT MIN(bucket) AS first FROM ${econActivity}`);
    const fullHistory = history?.first && new Date(history.first) <= new Date(now - 14 * DAY);
    const outputGrowth = fullHistory && prevWeek.output > 0 ? week.output / prevWeek.output - 1 : 0;

    const treasury = await getBalance(tx, sys('treasury'));
    const reserve = model.reserveRatio(treasury, state.totalSupply);
    const minted = await one(
      tx,
      sql`SELECT COALESCE(SUM(amount), 0) AS minted FROM ${supplyEvents}
          WHERE kind IN ('mint', 'stimulus') AND created_at > ${new Date(now - 30 * DAY)}`,
    );
    const mintRatio30d = Number(minted?.minted ?? 0) / Math.max(1, Number(state.totalSupply));
    const confidence = model.emaStep(
      state.confidence,
      model.confidenceTarget({ inflation7d, mintRatio30d, reserve }, cfg),
      hours,
      12,
    );
    const depositSpread = setting('bank').depositSpread;
    // Smoothing must not let the published rate sit below the real-rate floor.
    const rate = model.clamp(
      Math.max(
        model.smoothRate(
          state.policyRate,
          model.policyRate({ inflation7d, outputGrowth, depositSpread }, cfg),
          hours,
        ),
        model.rateFloor({ inflation7d, depositSpread }, cfg),
      ),
      cfg.rateMin,
      cfg.rateMax,
    );
    const phase = model.economicPhase({ reserve, confidence, inflation7d, outputGrowth }, cfg);

    await tx
      .update(monetaryState)
      .set({
        cpi,
        wageIndex,
        policyRate: rate,
        confidence,
        phase,
        demandShort,
        demandLong,
        referenceSupply,
        moneyEma,
        activeEma,
        perCapitaMoney,
        lastTickAt: now,
        updatedAt: now,
      })
      .where(eq(monetaryState.id, 1));

    const circulating = await one(
      tx,
      sql`SELECT COALESCE(SUM(balance), 0) AS total FROM accounts WHERE owner_type = 'user'`,
    );
    const day = await activityWindow(tx, new Date(now - DAY), now);
    const txCount = await one(
      tx,
      sql`SELECT COUNT(*) AS c FROM transactions WHERE created_at > ${new Date(now - DAY)}`,
    );
    const gold = await one(tx, sql`SELECT price FROM ${companies} WHERE ticker = 'GOLD'`);
    const circ = BigInt(circulating?.total ?? 0);
    // Gini on every snapshot: it used to be written once a day onto the latest
    // row, and the next hourly row reset it to 0 for the other 23 hours.
    const wealth = await tx.execute(
      sql`SELECT net_worth FROM ${users} WHERE net_worth > 0 ORDER BY net_worth DESC LIMIT 50000`,
    );
    const gini = model.gini(wealth.rows.map((row) => BigInt(row.net_worth)));
    const snapshot = {
      takenAt: now,
      totalSupply: state.totalSupply,
      circulating: circ,
      treasury,
      cpi,
      inflation7d,
      policyRate: rate,
      confidence,
      gdp: day.output,
      nominalSpend: day.spend,
      velocity: circ > 0n ? (Number(week.spend) / Number(circ)) * 52 : 0,
      activeUsers24h: Number(active?.d1 ?? 0),
      activeUsers7d: active7d,
      totalUsers: Number(active?.total ?? 0),
      txCount24h: Number(txCount?.c ?? 0),
      phase,
      goldPrice: gold?.price ?? null,
      gini,
    };
    await tx.insert(economySnapshots).values(snapshot);

    if (phase !== state.phase) {
      await createNews(tx, {
        kind: 'phase',
        headlineKey: `news.phase.${phase}`,
        params: { from: state.phase, to: phase },
        data: {
          cpi,
          inflation7d,
          confidence,
          rate,
          reserve,
          activeUsers: Number(active?.d1 ?? 0),
          multiplier: model.PHASE_MULTIPLIERS[phase] ?? 1,
        },
        importance: phase === 'crisis' || phase === 'boom' ? 3 : 2,
        impact: (model.PHASE_MULTIPLIERS[phase] ?? 1) - 1,
        ttlHours: 24,
      });
    }

    return {
      previous: state,
      cpi,
      wageIndex,
      rate,
      confidence,
      phase,
      inflation7d,
      outputGrowth,
      reserve,
      snapshot,
    };
  });
}

/** Daily wealth-distribution metric stored on the latest snapshot. */
export async function computeGini(db = getDb()) {
  const result = await db.execute(
    sql`SELECT net_worth FROM ${users} WHERE net_worth > 0 ORDER BY net_worth DESC LIMIT 50000`,
  );
  const value = model.gini(result.rows.map((row) => BigInt(row.net_worth)));
  await db.execute(
    sql`UPDATE ${economySnapshots} SET gini = ${value} WHERE id = (SELECT MAX(id) FROM ${economySnapshots})`,
  );
  return value;
}

/* ───────────────────────────── Automatic expansion & stimulus ───────────────────────────── */

/**
 * Weekly check: as the population grows the economy needs more money.
 * Up to the reference gap this expansion is inflation-neutral.
 */
export async function checkExpansion({ db = getDb() } = {}) {
  const cfg = setting('monetary');
  const state = await getMonetaryState(db, { fresh: true });
  const [{ expanded } = { expanded: 0 }] = (
    await db.execute(
      sql`SELECT COALESCE(SUM(amount), 0)::text AS expanded FROM ${supplyEvents} WHERE kind = 'expansion'`,
    )
  ).rows;
  const room = model.expansionRoom({ ...state, expanded: BigInt(expanded ?? 0) }, cfg);
  if (room <= 0n) return null;
  if (cfg.autoExpansion) {
    return mint({ amount: room, reason: 'population growth', kind: 'expansion', source: 'worker' });
  }
  const [proposal] = await db
    .insert(monetaryProposals)
    .values({ kind: 'expansion', amount: room, reason: 'population growth' })
    .returning();
  return { proposal };
}

/** Daily check: if the treasury is critically low, propose (or apply) a stimulus. */
export async function checkStimulus({ db = getDb() } = {}) {
  const cfg = setting('monetary');
  const state = await getMonetaryState(db, { fresh: true });
  if (state.reserve >= cfg.healthCritical) return null;
  const pending = await db
    .select({ id: monetaryProposals.id })
    .from(monetaryProposals)
    .where(and(eq(monetaryProposals.status, 'pending'), eq(monetaryProposals.kind, 'stimulus')))
    .limit(1);
  if (pending.length) return null;
  const amount = BigInt(Math.round(Number(state.totalSupply) * cfg.stimulusRatio));
  if (cfg.autoStimulus) {
    return mint({ amount, reason: 'automatic crisis stimulus', kind: 'stimulus', source: 'worker' });
  }
  const preview = model.previewMint(state, amount, cfg);
  const [proposal] = await db
    .insert(monetaryProposals)
    .values({
      kind: 'stimulus',
      amount,
      reason: 'treasury below critical reserve',
      meta: {
        reserve: state.reserve,
        inflationEstimate: preview.inflationEstimate,
        confidenceAfter: preview.confidenceAfter,
      },
    })
    .returning();
  return { proposal };
}

/** Approves or rejects a pending proposal (panel / admin command). */
export async function decideProposal({ id, approve, actorId, source = 'panel' }) {
  const db = getDb();
  const [proposal] = await db.select().from(monetaryProposals).where(eq(monetaryProposals.id, id));
  if (!proposal || proposal.status !== 'pending') throw new AppError('errors.not_found');
  await db
    .update(monetaryProposals)
    .set({ status: approve ? 'approved' : 'rejected', decidedBy: actorId, decidedAt: new Date() })
    .where(eq(monetaryProposals.id, id));
  if (!approve) return { proposal, applied: false };
  const result = await mint({
    amount: proposal.amount,
    reason: proposal.reason,
    actorId,
    kind: proposal.kind,
    source,
  });
  return { proposal, applied: true, result };
}

/** Recent snapshots for charts. */
export async function snapshots({ hours = 24 * 7, db = getDb() } = {}) {
  return db
    .select()
    .from(economySnapshots)
    .where(gte(economySnapshots.takenAt, new Date(Date.now() - hours * HOUR)))
    .orderBy(economySnapshots.takenAt);
}
