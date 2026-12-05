import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { InsufficientFundsError } from '../src/errors.js';
import {
  auditLedger,
  claimOperation,
  getBalance,
  getUserBalances,
  post,
  sys,
  transfer,
  wallet,
} from '../src/ledger/index.js';
import { burn, getMonetaryState, mint } from '../src/monetary/index.js';
import { closeDb, createTestUser, dbAvailable, getDb, resetDatabase } from './helpers.js';

describe.skipIf(!dbAvailable())('ledger', () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => {
    await closeDb();
  });

  it('genesis puts the whole supply into the ledger', async () => {
    const report = await auditLedger();
    expect(report.ok).toBe(true);
    expect(report.supply).toBe(10_000_000_000n);
    const treasury = await getBalance(null, sys('treasury'));
    expect(treasury).toBeGreaterThan(9_000_000_000n);
  });

  it('moves money between accounts and keeps the invariant', async () => {
    const user = await createTestUser();
    const db = getDb();
    await db.transaction((tx) =>
      transfer(tx, {
        from: sys('treasury'),
        to: wallet(user.id),
        amount: 5_000n,
        type: 'test',
        userId: user.id,
      }),
    );
    expect((await getUserBalances(null, user.id)).wallet).toBe(5_000n);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('rejects overdrafts without side effects', async () => {
    const a = await createTestUser();
    const b = await createTestUser();
    const db = getDb();
    await db.transaction((tx) =>
      transfer(tx, { from: sys('treasury'), to: wallet(a.id), amount: 100n, type: 'test' }),
    );
    await expect(
      db.transaction((tx) =>
        transfer(tx, { from: wallet(a.id), to: wallet(b.id), amount: 101n, type: 'pay' }),
      ),
    ).rejects.toBeInstanceOf(InsufficientFundsError);
    expect((await getUserBalances(null, a.id)).wallet).toBe(100n);
    expect((await getUserBalances(null, b.id)).wallet).toBe(0n);
  });

  it('never goes negative under 50 concurrent debits', async () => {
    const a = await createTestUser();
    const b = await createTestUser();
    const db = getDb();
    await db.transaction((tx) =>
      transfer(tx, { from: sys('treasury'), to: wallet(a.id), amount: 2_000n, type: 'test' }),
    );
    const attempts = Array.from({ length: 50 }, () =>
      db
        .transaction((tx) =>
          transfer(tx, { from: wallet(a.id), to: wallet(b.id), amount: 100n, type: 'pay' }),
        )
        .then(() => 'ok')
        .catch((error) => (error instanceof InsufficientFundsError ? 'nsf' : Promise.reject(error))),
    );
    const results = await Promise.all(attempts);
    expect(results.filter((r) => r === 'ok')).toHaveLength(20);
    const balances = await getUserBalances(null, a.id);
    expect(balances.wallet).toBe(0n);
    expect((await getUserBalances(null, b.id)).wallet).toBe(2_000n);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('multi-leg posts are atomic', async () => {
    const a = await createTestUser();
    const db = getDb();
    await db.transaction((tx) =>
      transfer(tx, { from: sys('treasury'), to: wallet(a.id), amount: 50n, type: 'test' }),
    );
    await expect(
      db.transaction((tx) =>
        post(tx, [
          { from: wallet(a.id), to: sys('treasury'), amount: 30n, type: 'a' },
          { from: wallet(a.id), to: sys('treasury'), amount: 30n, type: 'b' },
        ]),
      ),
    ).rejects.toBeInstanceOf(InsufficientFundsError);
    expect((await getUserBalances(null, a.id)).wallet).toBe(50n);
  });

  it('minting raises supply and prices; burning lowers supply', async () => {
    const before = await getMonetaryState(null, { fresh: true });
    const { preview } = await mint({ amount: 1_000_000_000n, reason: 'test', actorId: 'admin' });
    const after = await getMonetaryState(null, { fresh: true });
    expect(after.totalSupply).toBe(before.totalSupply + 1_000_000_000n);
    expect(after.cpi).toBeGreaterThan(before.cpi);
    expect(after.confidence).toBeLessThan(before.confidence);
    expect(preview.inflationEstimate).toBeGreaterThan(0);
    await burn({ amount: 500_000_000n, reason: 'test', actorId: 'admin' });
    const final = await getMonetaryState(null, { fresh: true });
    expect(final.totalSupply).toBe(after.totalSupply - 500_000_000n);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('idempotent operations reject duplicates', async () => {
    const db = getDb();
    await db.transaction((tx) => claimOperation(tx, 'interaction-1', 'test', '1'));
    await expect(db.transaction((tx) => claimOperation(tx, 'interaction-1', 'test', '1'))).rejects.toThrow();
  });
});
