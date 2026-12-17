/**
 * Pure monetary formulas. No I/O — everything here is unit tested and reused
 * by the live engine, the mint preview screen and the economy simulator.
 *
 * Units:
 *  - CPI: index, 100 = genesis price level
 *  - policy rate: % per day (0.2 = 0.2 %/day)
 *  - inflation7d: fraction per week (0.01 = +1 % in 7 days)
 */

export const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

export const PHASES = Object.freeze(['boom', 'expansion', 'stable', 'recession', 'crisis']);

export const PHASE_MULTIPLIERS = Object.freeze({
  boom: 1.15,
  expansion: 1.05,
  stable: 1,
  recession: 0.9,
  crisis: 0.8,
});

export const PHASE_ICONS = Object.freeze({
  boom: '☀️',
  expansion: '🌤️',
  stable: '☁️',
  recession: '🌧️',
  crisis: '⛈️',
});

const toNumber = (value) => (typeof value === 'bigint' ? Number(value) : Number(value ?? 0));

/** Treasury reserve ratio h = treasury / total supply. */
export function reserveRatio(treasury, totalSupply) {
  const supply = toNumber(totalSupply);
  return supply > 0 ? toNumber(treasury) / supply : 0;
}

/**
 * Reward multiplier from treasury health. A rich treasury pays generously, a
 * depleted one enforces austerity: f(h) = clamp(√(h / target), min, max).
 */
export function healthFactor(treasury, totalSupply, cfg) {
  const h = reserveRatio(treasury, totalSupply);
  return clamp(Math.sqrt(h / cfg.healthTarget), cfg.healthMin, cfg.healthMax);
}

/** Reference money supply the economy "needs" given its active population. */
export function referenceSupply(genesisSupply, activeUsers, cfg) {
  const { baseline, elasticity, maxGrowth } = cfg.population;
  const growth = clamp((Math.max(activeUsers, 1) / baseline) ** elasticity, 1, maxGrowth);
  return BigInt(Math.round(toNumber(genesisSupply) * growth));
}

/** Demand heat: short EMA of spend/output relative to the long EMA. */
export function demandFactor(short, long, [lo, hi] = [0.85, 1.25]) {
  if (!short || !long || long <= 0) return 1;
  return clamp(short / long, lo, hi);
}

/**
 * Price level the economy converges to: P* = 100 × (M / M_ref) × D.
 * `money`/`referenceMoney` (players' money, see below) take precedence over
 * the legacy total-supply pair, which still drives the mint preview.
 */
export function targetCpi(
  { totalSupply, referenceSupply: ref, money, referenceMoney, demandShort, demandLong },
  cfg,
) {
  const m = money ?? totalSupply;
  const r = money !== undefined && money !== null ? referenceMoney : ref;
  const supplyFactor = toNumber(r) > 0 ? toNumber(m) / toNumber(r) : 1;
  return 100 * supplyFactor * demandFactor(demandShort, demandLong, cfg.demandClamp);
}

/*
 * Players' money. The treasury holds most of the supply and pays wages and
 * rewards to players without changing the total, so a CPI built on the total
 * never saw players getting richer. M counts only what players hold (wallets,
 * banks and locked term deposits); M_ref is what the active population is
 * expected to hold at CPI 100 and can shrink when players leave.
 */

/** Active players used for M_ref, never below the floor that tames tiny servers. */
export const effectiveUsers = (activeEma, cfg) => Math.max(activeEma ?? 0, cfg.money.minUsers);

/** One-off calibration so switching to players' money does not jump the CPI: M / M_ref = CPI / 100. */
export const calibratePerCapita = (money, activeEma, cpi, cfg) =>
  toNumber(money) / (cpi / 100) / effectiveUsers(activeEma, cfg);

/**
 * Moves the reference real money per player toward today's level, at most
 * ±`organicGrowth` per day, never below `perCapitaFloor` (a new server where
 * everyone starts at zero must not read early saving as inflation). The first
 * step adopts today's level, so switching definitions does not jump the CPI.
 */
export function stepPerCapita(previous, current, hours, cfg) {
  const { organicGrowth, perCapitaFloor } = cfg.money;
  const now = Math.max(perCapitaFloor, Number.isFinite(current) ? current : 0);
  if (!(previous > 0)) return now;
  const step = (1 + organicGrowth) ** (hours / 24);
  return Math.max(perCapitaFloor, clamp(now, previous / step, previous * step));
}

/** Nominal money the active population holds at the per-player floor. */
export const floorMoney = (activeEma, cpi, cfg) =>
  cfg.money.perCapitaFloor * effectiveUsers(activeEma, cfg) * (cpi / 100);

/**
 * Idle business revenue multiplier while few players are active economy-wide:
 * activeEma / minUsers, bounded to [businessPopulationMin, 1]. At minUsers or more it pays in full.
 */
export function businessPopulationFactor(activeEma, cfg) {
  const money = cfg?.money;
  if (!money?.minUsers) return 1;
  const min = money.businessPopulationMin ?? 1;
  const ratio = Number.isFinite(activeEma) ? activeEma / money.minUsers : 1;
  return clamp(ratio, min, 1);
}

/** Real money the active population is expected to hold. */
export const referenceMoney = (perCapita, activeEma, cfg) => perCapita * effectiveUsers(activeEma, cfg);

/**
 * Liquidity gap: equilibrium money (M_ref at today's prices) over actual M.
 * Above 1 players are short of money (rewards open up), below 1 there is more
 * money than prices have absorbed yet (rewards tighten). Bounded.
 */
export function liquidityFactor({ money, perCapitaMoney, activeEma, cpi }, cfg) {
  const m = toNumber(money);
  if (!(m > 0) || !(perCapitaMoney > 0)) return 1;
  const equilibrium = referenceMoney(perCapitaMoney, activeEma, cfg) * (cpi / 100);
  const { liquidityElasticity: beta, liquidityMin, liquidityMax } = cfg.money;
  return clamp((equilibrium / m) ** beta, liquidityMin, liquidityMax);
}

/** Moves the CPI toward its target, capped at ±dailyCap per 24h. */
export function stepCpi(current, target, hours, dailyCap) {
  const maxRatio = (1 + dailyCap) ** (hours / 24);
  const desired = target / current;
  return current * clamp(desired, 1 / maxRatio, maxRatio);
}

/** Immediate "expectations" shock when money is printed. */
export function mintShock(cpi, amount, totalSupply, alpha) {
  const supply = toNumber(totalSupply);
  if (supply <= 0) return cpi;
  return cpi * (1 + alpha * (toNumber(amount) / supply));
}

/** Exponential moving average step with a half-life (hours). */
export function emaStep(previous, value, hours, halfLifeHours) {
  if (previous === null || previous === undefined || !Number.isFinite(previous)) return value;
  const k = 1 - 0.5 ** (hours / halfLifeHours);
  return previous + (value - previous) * k;
}

/**
 * Taylor-like policy rule in %/day.
 * i = neutral + 1.5 × (π_daily − π*_daily) + 0.1 × output growth (%/week ÷ 7)
 */
export function policyRate({ inflation7d, outputGrowth, depositSpread = 0 }, cfg) {
  const piDaily = (inflation7d * 100) / 7;
  const targetDaily = (cfg.inflationTarget * 100) / 7;
  const growth = clamp(outputGrowth * 100, -25, 25) / 7;
  const taylor = cfg.neutralRate + 1.5 * (piDaily - targetDaily) + 0.1 * growth;
  return clamp(Math.max(taylor, rateFloor({ inflation7d, depositSpread }, cfg)), cfg.rateMin, cfg.rateMax);
}

/**
 * Lowest policy rate: inflation plus `realFloor` %/day (plus the deposit
 * spread). Since 1.2 deposits are capped at the neutral rate (see
 * `bankRates`), so this floor tightens loans only and never prints money.
 * Uses CPI inflation only: feeding money growth back in would loop, because
 * deposit interest itself is paid out of the treasury into players' money.
 */
export function rateFloor({ inflation7d, depositSpread = 0 }, cfg) {
  if (cfg.realFloor === undefined || cfg.realFloor === null) return -Infinity;
  return (inflation7d * 100) / 7 + cfg.realFloor + depositSpread;
}

/** Smooths the published rate so it never jumps wildly between ticks. */
export const smoothRate = (previous, target, hours) => emaStep(previous, target, hours, 6);

/** Currency confidence (0–100) target from inflation, recent printing and treasury health. */
export function confidenceTarget({ inflation7d, mintRatio30d, reserve }, cfg) {
  const inflationPenalty = 300 * Math.max(0, inflation7d - cfg.inflationTarget);
  const deflationPenalty = 150 * Math.max(0, -inflation7d - 0.03);
  const printingPenalty = 250 * Math.max(0, mintRatio30d);
  const healthBonus = 10 * clamp(reserve / cfg.healthTarget - 1, -1, 0.5);
  return clamp(78 - inflationPenalty - deflationPenalty - printingPenalty + healthBonus, 0, 100);
}

/** Instant confidence loss when printing: −2 points per 1 % of supply, at most −40. */
export const confidenceShock = (confidence, amount, totalSupply) =>
  clamp(confidence - Math.min(40, 200 * (toNumber(amount) / Math.max(1, toNumber(totalSupply)))), 0, 100);

/** Business-cycle phase ("economy weather"). */
export function economicPhase({ reserve, confidence, inflation7d, outputGrowth }, cfg) {
  if (reserve < cfg.healthCritical || confidence < 25 || inflation7d > 0.15) return 'crisis';
  if (outputGrowth < -0.1 || reserve < cfg.healthCritical * 1.5 || inflation7d < -0.08) return 'recession';
  if (outputGrowth > 0.15 && confidence > 70) return 'boom';
  if (outputGrowth > 0.03) return 'expansion';
  return 'stable';
}

/** Wages follow prices with a lag (sticky wages): EMA with a 7 day half-life. */
export const stepWageIndex = (wageIndex, cpi, hours) => emaStep(wageIndex, cpi, hours, 24 * 7);

/** Inflation over a window from two CPI readings. */
export const inflation = (cpiNow, cpiThen) => (cpiThen > 0 ? cpiNow / cpiThen - 1 : 0);

/**
 * Projects the consequences of printing `amount` new coins.
 * Used by the confirmation screen so admins see the cost before acting.
 */
export function previewMint(state, amount, cfg) {
  const supply = toNumber(state.totalSupply);
  const mint = toNumber(amount);
  const supplyAfter = supply + mint;
  const ratioOfSupply = supply > 0 ? mint / supply : 0;
  const cpiImmediate = mintShock(state.cpi, amount, state.totalSupply, cfg.mintShockAlpha);
  const cpiLongRun = targetCpi({ ...state, totalSupply: BigInt(Math.round(supplyAfter)) }, cfg);
  const cpiLongRunFromCurrent = Math.max(
    cpiImmediate,
    cpiLongRun * (state.cpi / Math.max(1, targetCpi(state, cfg))),
  );
  const inflationEstimate = inflation(cpiLongRunFromCurrent, state.cpi);
  const confidenceAfter = confidenceShock(state.confidence, amount, state.totalSupply);
  const rateAfter = policyRate({ inflation7d: inflationEstimate, outputGrowth: 0 }, cfg);
  const realWageLoss = 1 - state.wageIndex / cpiImmediate / (state.wageIndex / state.cpi);
  return {
    amount: BigInt(Math.round(mint)),
    supplyAfter: BigInt(Math.round(supplyAfter)),
    ratioOfSupply,
    cpiBefore: state.cpi,
    cpiImmediate,
    cpiLongRun: cpiLongRunFromCurrent,
    inflationEstimate,
    confidenceBefore: state.confidence,
    confidenceAfter,
    policyRateBefore: state.policyRate,
    policyRateAfter: Math.max(state.policyRate, rateAfter),
    realWageLoss,
    savingsLoss: 1 - state.cpi / cpiLongRunFromCurrent,
    goldPriceChange:
      ((cpiLongRunFromCurrent / state.cpi) * (1 + (75 - confidenceAfter) / 150)) /
        (1 + (75 - state.confidence) / 150) -
      1,
  };
}

/** How far the current supply is below the population-adjusted reference (room for inflation-free expansion). */
export function expansionRoom({ totalSupply, referenceSupply: ref, genesisSupply, expanded = 0n }, cfg) {
  let gap = toNumber(ref) - toNumber(totalSupply);
  // Only population growth (the reference rising above genesis) may be printed.
  // Money burned by taxes and sinks also lowers the supply, but refilling that
  // gap would quietly undo every sink, so it does not count as room.
  if (genesisSupply !== undefined && genesisSupply !== null)
    gap = Math.min(gap, toNumber(ref) - toNumber(genesisSupply) - toNumber(expanded));
  if (gap <= 0) return 0n;
  const cap = toNumber(totalSupply) * cfg.expansionWeeklyCap;
  return BigInt(Math.floor(Math.min(gap, cap)));
}

/** Gini coefficient of a list of non-negative wealth values. */
export function gini(values) {
  const sorted = values
    .map(toNumber)
    .filter((v) => v >= 0)
    .sort((a, b) => a - b);
  const n = sorted.length;
  if (n < 2) return 0;
  const total = sorted.reduce((sum, v) => sum + v, 0);
  if (total === 0) return 0;
  let weighted = 0;
  for (let i = 0; i < n; i++) weighted += (i + 1) * sorted[i];
  return (2 * weighted) / (n * total) - (n + 1) / n;
}
