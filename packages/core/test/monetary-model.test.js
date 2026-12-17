import { describe, expect, it } from 'vitest';
import * as m from '../src/monetary/model.js';
import { DEFAULT_SETTINGS } from '../src/settings/defaults.js';
import { niceRound, parseAmount } from '../src/util/money.js';

const cfg = DEFAULT_SETTINGS.monetary;
const base = {
  totalSupply: 10_000_000_000n,
  referenceSupply: 10_000_000_000n,
  cpi: 100,
  wageIndex: 100,
  policyRate: 0.2,
  confidence: 75,
  demandShort: null,
  demandLong: null,
};

describe('monetary model', () => {
  it('treasury health scales rewards between bounds', () => {
    expect(m.healthFactor(10n, 100n, cfg)).toBeCloseTo(Math.sqrt(0.1 / cfg.healthTarget));
    expect(m.healthFactor(0n, 100n, cfg)).toBe(cfg.healthMin);
    // a full treasury no longer pins rewards to the cap (it used to: target 0.35)
    expect(m.healthFactor(100n, 100n, cfg)).toBeCloseTo(
      Math.min(cfg.healthMax, Math.sqrt(1 / cfg.healthTarget)),
    );
  });

  it('target CPI follows supply relative to the reference supply', () => {
    expect(m.targetCpi(base, cfg)).toBeCloseTo(100);
    expect(m.targetCpi({ ...base, totalSupply: 11_000_000_000n }, cfg)).toBeCloseTo(110);
    expect(m.targetCpi({ ...base, referenceSupply: 20_000_000_000n }, cfg)).toBeCloseTo(50);
  });

  it('CPI moves at most dailyCap per day', () => {
    const next = m.stepCpi(100, 200, 24, 0.05);
    expect(next).toBeCloseTo(105);
    expect(m.stepCpi(100, 101, 24, 0.05)).toBeCloseTo(101);
  });

  it('printing money has visible costs', () => {
    const preview = m.previewMint(base, 1_000_000_000n, cfg);
    expect(preview.ratioOfSupply).toBeCloseTo(0.1);
    expect(preview.cpiImmediate).toBeCloseTo(105);
    expect(preview.cpiLongRun).toBeGreaterThanOrEqual(preview.cpiImmediate);
    expect(preview.inflationEstimate).toBeGreaterThan(0.05);
    expect(preview.confidenceAfter).toBeLessThan(base.confidence);
    expect(preview.policyRateAfter).toBeGreaterThan(base.policyRate);
    expect(preview.savingsLoss).toBeGreaterThan(0);
  });

  it('population growth creates inflation-free room for expansion', () => {
    const ref = m.referenceSupply(10_000_000_000n, 10_000, cfg);
    expect(ref).toBeGreaterThan(10_000_000_000n);
    const room = m.expansionRoom({ totalSupply: 10_000_000_000n, referenceSupply: ref }, cfg);
    expect(room).toBe(200_000_000n);
  });

  it('policy rate reacts to inflation', () => {
    const calm = m.policyRate({ inflation7d: cfg.inflationTarget, outputGrowth: 0 }, cfg);
    const hot = m.policyRate({ inflation7d: 0.05, outputGrowth: 0 }, cfg);
    expect(calm).toBeCloseTo(cfg.neutralRate);
    expect(hot).toBeGreaterThan(calm);
  });

  it('caps the output-growth term so one busy week cannot spike the rate', () => {
    const calm = m.policyRate({ inflation7d: cfg.inflationTarget, outputGrowth: 0 }, cfg);
    const surge = m.policyRate({ inflation7d: cfg.inflationTarget, outputGrowth: 50 }, cfg);
    expect(surge - calm).toBeCloseTo((0.1 * 25) / 7);
  });

  it('phase detection', () => {
    expect(m.economicPhase({ reserve: 0.01, confidence: 80, inflation7d: 0, outputGrowth: 0 }, cfg)).toBe(
      'crisis',
    );
    expect(m.economicPhase({ reserve: 0.4, confidence: 80, inflation7d: 0, outputGrowth: 0.2 }, cfg)).toBe(
      'boom',
    );
    expect(m.economicPhase({ reserve: 0.4, confidence: 60, inflation7d: 0, outputGrowth: 0 }, cfg)).toBe(
      'stable',
    );
  });

  it('gini coefficient', () => {
    expect(m.gini([1, 1, 1, 1])).toBeCloseTo(0);
    expect(m.gini([0, 0, 0, 100])).toBeCloseTo(0.75);
  });
});

describe('money helpers', () => {
  it('parses friendly amounts', () => {
    expect(parseAmount('1500')).toBe(1500n);
    expect(parseAmount('1,500')).toBe(1500n);
    expect(parseAmount('2.5k')).toBe(2500n);
    expect(parseAmount('1,5m')).toBe(1_500_000n);
    expect(parseAmount('all', { available: 42n })).toBe(42n);
    expect(parseAmount('hepsi', { available: 42n })).toBe(42n);
    expect(parseAmount('half', { available: 42n })).toBe(21n);
    expect(parseAmount('25%', { available: 400n })).toBe(100n);
    expect(parseAmount('%25', { available: 400n })).toBe(100n);
    expect(parseAmount('yarım', { available: 42n })).toBe(21n);
    for (const word of ['alles', 'todo', 'tout', 'tudo', 'всё']) {
      expect(parseAmount(word, { available: 42n }), word).toBe(42n);
    }
    for (const word of ['hälfte', 'mitad', 'moitié', 'metade', 'половина']) {
      expect(parseAmount(word, { available: 42n }), word).toBe(21n);
    }
    expect(parseAmount('-5')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
  });

  it('rounds prices nicely', () => {
    expect(niceRound(1234)).toBe(1230);
    expect(niceRound(56789)).toBe(56800);
    expect(niceRound(42.4)).toBe(42);
  });
});

describe('economy desk: players money, liquidity and the real-rate floor', () => {
  const bank = DEFAULT_SETTINGS.bank;

  it('genesis reserve gives neutral rewards instead of sitting on the cap', () => {
    const factor = m.healthFactor(9_480_000_000n, 10_000_000_000n, cfg);
    expect(factor).toBeGreaterThan(0.95);
    expect(factor).toBeLessThan(cfg.healthMax);
  });

  it('CPI follows players money, not the treasury', () => {
    const perCapita = m.calibratePerCapita(63_000, 2, 100, cfg);
    const ref = m.referenceMoney(perCapita, 2, cfg);
    const at = (money) => m.targetCpi({ money, referenceMoney: ref }, cfg);
    expect(at(63_000)).toBeCloseTo(100);
    expect(at(69_300)).toBeCloseTo(110);
    // the treasury and total supply are ignored once players money is given
    expect(
      m.targetCpi({ money: 63_000, referenceMoney: ref, totalSupply: 99n, referenceSupply: 1n }, cfg),
    ).toBeCloseTo(100);
  });

  it('calibration keeps the current CPI and small servers use the user floor', () => {
    const perCapita = m.calibratePerCapita(120_000, 3, 110, cfg);
    const ref = m.referenceMoney(perCapita, 3, cfg);
    expect(m.targetCpi({ money: 120_000, referenceMoney: ref }, cfg)).toBeCloseTo(110);
    expect(m.effectiveUsers(2, cfg)).toBe(cfg.money.minUsers);
    // reference money shrinks when the active population falls (above the floor)
    expect(m.referenceMoney(1000, 50, cfg)).toBeLessThan(m.referenceMoney(1000, 80, cfg));
  });

  it('reference money per player grows organically, capped, never below the floor', () => {
    const { organicGrowth, perCapitaFloor } = cfg.money;
    expect(m.stepPerCapita(null, 10, 1, cfg)).toBe(perCapitaFloor);
    expect(m.stepPerCapita(null, 200_000, 1, cfg)).toBe(200_000);
    // a windfall is only followed at the organic pace: the rest is inflation
    expect(m.stepPerCapita(100_000, 1_000_000, 24, cfg)).toBeCloseTo(100_000 * (1 + organicGrowth));
    expect(m.stepPerCapita(100_000, 104_000, 24, cfg)).toBeCloseTo(104_000);
    // shrinking is capped too, and the floor still holds
    expect(m.stepPerCapita(60_000, 1, 24, cfg)).toBeCloseTo(60_000 / (1 + organicGrowth));
    expect(m.stepPerCapita(52_000, 1, 24, cfg)).toBe(perCapitaFloor);
    // below the floor the money term is neutral (no deflation on a fresh server)
    const ref = m.referenceMoney(perCapitaFloor, 3, cfg);
    const money = Math.max(1_000, m.floorMoney(3, 100, cfg));
    expect(m.targetCpi({ money, referenceMoney: ref }, cfg)).toBeCloseTo(100);
  });

  it('liquidity factor tightens on excess money and stays bounded', () => {
    const perCapitaMoney = m.calibratePerCapita(100_000, 20, 100, cfg);
    const state = { perCapitaMoney, activeEma: 20, cpi: 100 };
    expect(m.liquidityFactor({ ...state, money: 100_000 }, cfg)).toBeCloseTo(1);
    expect(m.liquidityFactor({ ...state, money: 150_000 }, cfg)).toBeLessThan(1);
    expect(m.liquidityFactor({ ...state, money: 50_000 }, cfg)).toBeGreaterThan(1);
    expect(m.liquidityFactor({ ...state, money: 10_000_000 }, cfg)).toBe(cfg.money.liquidityMin);
    expect(m.liquidityFactor({ ...state, money: 1 }, cfg)).toBe(cfg.money.liquidityMax);
    expect(m.liquidityFactor({ money: 0, perCapitaMoney: null }, cfg)).toBe(1);
  });

  it('idle business revenue shrinks on a small population, never below the floor', () => {
    const min = cfg.money.businessPopulationMin;
    expect(m.businessPopulationFactor(cfg.money.minUsers, cfg)).toBe(1);
    expect(m.businessPopulationFactor(500, cfg)).toBe(1);
    expect(m.businessPopulationFactor(cfg.money.minUsers * 0.7, cfg)).toBeCloseTo(0.7);
    expect(m.businessPopulationFactor(1, cfg)).toBe(min);
    expect(m.businessPopulationFactor(Number.NaN, cfg)).toBe(1);
    expect(m.businessPopulationFactor(3, { money: { minUsers: 10 } })).toBe(1);
  });

  it('deposits always beat inflation (real-rate floor), within the cap', () => {
    for (const inflation7d of [-0.05, 0, 0.002, 0.01, 0.03, 0.08]) {
      const rate = m.policyRate({ inflation7d, outputGrowth: 0, depositSpread: bank.depositSpread }, cfg);
      const deposit = rate - bank.depositSpread;
      const inflationDaily = (inflation7d * 100) / 7;
      if (rate < cfg.rateMax) expect(deposit - inflationDaily).toBeGreaterThanOrEqual(cfg.realFloor - 1e-9);
      expect(rate).toBeLessThanOrEqual(cfg.rateMax);
    }
  });

  it('mint preview uses the same gold/confidence slope as the price engine', () => {
    const preview = m.previewMint(base, 1_000_000_000n, cfg);
    const cpiMove = preview.cpiLongRun / base.cpi;
    const engine = (confidence) => 1 + (75 - confidence) / 150;
    expect(preview.goldPriceChange).toBeCloseTo(
      (cpiMove * engine(preview.confidenceAfter)) / engine(base.confidence) - 1,
    );
  });
});
