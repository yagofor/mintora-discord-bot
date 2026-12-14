import { economySnapshots, interactiveSessions, users } from '@mintora/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLedger, bank, getUserBalances, post, sys, wallet } from '../src/ledger/index.js';
import { getMonetaryState, mint, monetaryTick, recordActivity } from '../src/monetary/index.js';
import { economyReport } from '../src/monetary/report.js';
import { expireSessions } from '../src/sessions/expiry.js';
import { createSession } from '../src/sessions/index.js';
import { DEFAULT_SETTINGS } from '../src/settings/defaults.js';
import { collectWealthTax } from '../src/tax/collect.js';
import { closeDb, createTestUser, dbAvailable, getDb, resetDatabase } from './helpers.js';

describe.skipIf(!dbAvailable())('monetary engine', () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => closeDb());

  it('hourly tick stores a snapshot and moves CPI toward the target after printing', async () => {
    await recordActivity(null, { sector: 'mining', spend: 50_000n, output: 120 });
    const first = await monetaryTick();
    expect(first.snapshot.totalSupply).toBe(10_000_000_000n);
    await mint({ amount: 2_000_000_000n, reason: 'test', actorId: 'owner' });
    const afterMint = await getMonetaryState(null, { fresh: true });
    expect(afterMint.cpi).toBeGreaterThan(105);
    // simulate 24 hours later
    const tick = await monetaryTick({ now: new Date(Date.now() + 24 * 3_600_000) });
    // money printed into the treasury has not reached players: after the
    // expectation shock it adds no further pressure on prices
    expect(tick.cpi).toBeGreaterThanOrEqual(afterMint.cpi - 1e-9);
    expect(tick.cpi).toBeLessThanOrEqual(120.1);
    const snapshots = await getDb().select().from(economySnapshots);
    expect(snapshots.length).toBe(2);
    const report = await economyReport();
    expect(report.events[0].kind).toBe('mint');
    expect(report.history.length).toBe(2);
  });

  it('CPI follows players money; Gini is on every snapshot; the rate keeps deposits real-positive', async () => {
    const a = await createTestUser();
    const b = await createTestUser();
    await getDb().transaction((tx) =>
      post(tx, [
        { from: sys('treasury'), to: wallet(a.id), amount: 90_000n, type: 'test' },
        { from: sys('treasury'), to: wallet(b.id), amount: 10_000n, type: 'test' },
      ]),
    );
    await getDb().update(users).set({ netWorth: 90_000n }).where(eq(users.id, a.id));
    await getDb().update(users).set({ netWorth: 10_000n }).where(eq(users.id, b.id));

    // first tick: money below the per-player floor is neutral, switching definitions must not move the CPI
    const first = await monetaryTick();
    expect(first.cpi).toBeCloseTo(100, 6);
    const calibrated = await getMonetaryState(null, { fresh: true });
    expect(calibrated.perCapitaMoney).toBeGreaterThan(0);
    expect(first.snapshot.gini).toBeGreaterThan(0.3);

    // the treasury pays players: the total supply is unchanged, the CPI must still react
    await getDb().transaction((tx) =>
      post(tx, [{ from: sys('treasury'), to: wallet(a.id), amount: 5_000_000n, type: 'test' }]),
    );
    const later = await monetaryTick({ now: new Date(Date.now() + 24 * 3_600_000) });
    expect(later.snapshot.totalSupply).toBe(first.snapshot.totalSupply);
    expect(later.cpi).toBeGreaterThan(100);
    // the next hourly snapshot keeps its Gini instead of resetting to 0
    expect(later.snapshot.gini).toBeGreaterThan(0.3);
    // deposits beat inflation
    const depositRate = later.rate - DEFAULT_SETTINGS.bank.depositSpread;
    expect(depositRate - (later.inflation7d * 100) / 7).toBeGreaterThanOrEqual(
      Math.min(DEFAULT_SETTINGS.monetary.realFloor, DEFAULT_SETTINGS.monetary.rateMax) - 1e-9,
    );
    const report = await economyReport();
    expect(report.staleHours).not.toBeNull();
    expect(report.activeUsers24h).toBeGreaterThanOrEqual(2);
  });

  it('money in dormant accounts does not move prices; deposits stay at the neutral rate', async () => {
    const { bankRates, __setMonetaryForTests } = await import('../src/monetary/index.js');
    const active = await createTestUser();
    const dormant = await createTestUser();
    await getDb()
      .update(users)
      .set({ lastActiveAt: new Date(Date.now() - 30 * 86_400_000) })
      .where(eq(users.id, dormant.id));
    const first = await monetaryTick();
    expect(first.cpi).toBeCloseTo(100, 6);
    // a windfall lands on a player who never comes back
    await getDb().transaction((tx) =>
      post(tx, [{ from: sys('treasury'), to: wallet(dormant.id), amount: 50_000_000n, type: 'test' }]),
    );
    const later = await monetaryTick({ now: new Date(Date.now() + 24 * 3_600_000) });
    expect(later.cpi).toBeCloseTo(100, 6);
    expect(active.id).not.toBe(dormant.id);
    // tightening never raises the deposit rate above neutral
    __setMonetaryForTests({
      cpi: 110,
      policyRate: DEFAULT_SETTINGS.monetary.rateMax,
      treasury: 1n,
      totalSupply: 1n,
    });
    expect(bankRates().deposit).toBeCloseTo(
      Math.max(0, DEFAULT_SETTINGS.monetary.neutralRate - DEFAULT_SETTINGS.bank.depositSpread),
    );
    expect(bankRates().loanBase).toBeGreaterThan(DEFAULT_SETTINGS.monetary.rateMax);
    __setMonetaryForTests(null);
  });

  it('wealth tax only hits the richest and burns a share', async () => {
    const rich = await createTestUser();
    const poor = await createTestUser();
    await getDb().transaction((tx) =>
      post(tx, [
        { from: sys('treasury'), to: bank(rich.id), amount: 50_000_000n, type: 'test' },
        { from: sys('treasury'), to: wallet(poor.id), amount: 1_000n, type: 'test' },
      ]),
    );
    await getDb().update(users).set({ netWorth: 50_000_000n }).where(eq(users.id, rich.id));
    await getDb().update(users).set({ netWorth: 1_000n }).where(eq(users.id, poor.id));
    const result = await collectWealthTax();
    expect(result.total).toBeGreaterThan(0n);
    expect((await getUserBalances(null, rich.id)).bank).toBeLessThan(50_000_000n);
    expect((await getUserBalances(null, poor.id)).wallet).toBe(1_000n);
    const audit = await auditLedger();
    expect(audit.ok).toBe(true);
    expect(audit.supply).toBeLessThan(10_000_000_000n);
  });

  it('expired sessions refund escrowed bets', async () => {
    const user = await createTestUser();
    await getDb().transaction(async (tx) => {
      await post(tx, [{ from: sys('treasury'), to: sys('escrow'), amount: 500n, type: 'test' }]);
      await createSession(tx, { userId: user.id, kind: 'blackjack', escrow: 500n, ttlMs: -1000 });
    });
    expect((await auditLedger()).escrowOk).toBe(true);
    const count = await expireSessions();
    expect(count).toBe(1);
    expect((await getUserBalances(null, user.id)).wallet).toBe(500n);
    const [session] = await getDb().select().from(interactiveSessions);
    expect(session.status).toBe('expired');
    expect((await auditLedger()).ok).toBe(true);
  });
});
