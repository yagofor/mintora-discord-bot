import { loans as loansTable } from '@mintora/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { commitCrime, createHeist, joinHeist, rob, startHeist } from '../src/crime/index.js';
import { capacityOf } from '../src/economy/bank.js';
import { breakDeposit, matureDeposits, openDeposit, payBankInterest } from '../src/economy/deposits.js';
import { buyPolicy, claimInsurance } from '../src/economy/insurance.js';
import {
  accrueLoanInterest,
  creditLimit,
  processOverdueLoans,
  repayLoan,
  takeLoan,
} from '../src/economy/loans.js';
import { payIncome } from '../src/income/index.js';
import { addItem, countItem } from '../src/items/index.js';
import { auditLedger, bank, getUserBalances, post, sys, wallet } from '../src/ledger/index.js';
import { getUser, updateUser } from '../src/users/index.js';
import { closeDb, createTestUser, dbAvailable, getDb, resetDatabase } from './helpers.js';

let op = 0;
const nextOp = () => `bk-${++op}`;
const fund = (ref, amount) =>
  getDb().transaction((tx) => post(tx, [{ from: sys('treasury'), to: ref, amount, type: 'test' }]));
const veteran = async (level = 35) => {
  const user = await createTestUser();
  await updateUser(null, user.id, {
    level,
    createdAt: new Date(Date.now() - 60 * 86_400_000),
    passive: false,
  });
  return getUser(user.id);
};

describe.skipIf(!dbAvailable())('banking & crime', () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => closeDb());

  it('loans: take, accrue, repay on time improves the credit score', async () => {
    const user = await veteran();
    const limit = creditLimit(user);
    expect(limit).toBeGreaterThan(0n);
    const { loan } = await takeLoan({ userId: user.id, amount: 5_000n, termDays: 7, operationId: nextOp() });
    expect((await getUserBalances(null, user.id)).wallet).toBe(5_000n);
    await getDb()
      .update(loansTable)
      .set({ lastAccrualAt: new Date(Date.now() - 2 * 86_400_000) })
      .where(eq(loansTable.id, loan.id));
    await accrueLoanInterest();
    const [accrued] = await getDb().select().from(loansTable).where(eq(loansTable.id, loan.id));
    expect(accrued.outstanding).toBeGreaterThan(5_000n);
    await fund(wallet(user.id), accrued.outstanding);
    const result = await repayLoan({ userId: user.id, amount: accrued.outstanding, operationId: nextOp() });
    expect(result.closed).toBe(true);
    expect((await getUser(user.id)).creditScore).toBeGreaterThan(600);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('overdue loans garnish income and default seizes cash', async () => {
    const user = await veteran();
    const { loan } = await takeLoan({ userId: user.id, amount: 4_000n, termDays: 3, operationId: nextOp() });
    await getDb()
      .update(loansTable)
      .set({ dueAt: new Date(Date.now() - 3_600_000) })
      .where(eq(loansTable.id, loan.id));
    await processOverdueLoans();
    const paid = await getDb().transaction((tx) =>
      payIncome(tx, { user, gross: 1_000n, type: 'work', taxable: false }),
    );
    expect(paid.deductions[0].amount).toBe(300n);
    await getDb()
      .update(loansTable)
      .set({ dueAt: new Date(Date.now() - 5 * 86_400_000) })
      .where(eq(loansTable.id, loan.id));
    await processOverdueLoans();
    const after = await getUser(user.id);
    expect(after.bankruptUntil).not.toBeNull();
    expect(after.creditScore).toBeLessThan(500);
    // 4000 loan + 1000 income − 300 garnished − 3700 seized (the remaining debt)
    expect((await getUserBalances(null, user.id)).wallet).toBe(1_000n);
    const [closed] = await getDb().select().from(loansTable).where(eq(loansTable.id, loan.id));
    expect(closed.status).toBe('defaulted');
    expect(closed.outstanding).toBe(0n);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('term deposits mature with interest; breaking costs a penalty; bank interest is paid daily', async () => {
    const user = await veteran();
    await fund(bank(user.id), 100_000n);
    const { deposit } = await openDeposit({
      userId: user.id,
      amount: 50_000n,
      termDays: 3,
      operationId: nextOp(),
    });
    const { deposit: second } = await openDeposit({
      userId: user.id,
      amount: 10_000n,
      termDays: 7,
      operationId: nextOp(),
    });
    const broken = await breakDeposit({ userId: user.id, depositId: second.id, operationId: nextOp() });
    expect(broken.penalty).toBe(500n);
    const matured = await matureDeposits({ now: new Date(deposit.maturesAt.getTime() + 1000) });
    expect(matured).toBe(1);
    const balances = await getUserBalances(null, user.id);
    expect(balances.bank).toBeGreaterThan(100_000n - 500n);
    const interest = await payBankInterest();
    expect(interest.paid).toBe(1);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('term deposits share the bank capacity (no unbounded risk-free interest)', async () => {
    const user = await veteran();
    const capacity = await capacityOf(null, await getUser(user.id));
    await fund(bank(user.id), capacity);
    await openDeposit({ userId: user.id, amount: capacity, termDays: 14, operationId: nextOp() });
    // the bank is empty again, but the locked principal still counts
    await fund(bank(user.id), 5_000n);
    await expect(
      openDeposit({ userId: user.id, amount: 5_000n, termDays: 14, operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'economy:bank.term_full' });
    expect((await auditLedger()).ok).toBe(true);
  });

  it('padlocks stop robberies; insurance refunds part of a theft', async () => {
    const robber = await veteran();
    const victim = await veteran();
    await fund(wallet(robber.id), 10_000n);
    await fund(wallet(victim.id), 20_000n);
    await getDb().transaction((tx) => addItem(tx, victim.id, 'padlock', 1));
    const blocked = await rob({ robberId: robber.id, targetId: victim.id, operationId: nextOp() });
    expect(blocked.padlock).toBe(true);
    expect(await countItem(null, victim.id, 'padlock')).toBe(0);
    await buyPolicy({ userId: victim.id, type: 'theft', operationId: nextOp() });
    const refund = await getDb().transaction((tx) =>
      claimInsurance(tx, { userId: victim.id, type: 'theft', loss: 1_000n }),
    );
    expect(refund).toBe(600n);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('passive players cannot be robbed; crimes always settle consistently', async () => {
    const robber = await veteran();
    const passive = await createTestUser();
    await fund(wallet(robber.id), 10_000n);
    await expect(rob({ robberId: robber.id, targetId: passive.id, operationId: nextOp() })).rejects.toThrow();
    const result = await commitCrime({ userId: robber.id, crimeKey: 'pickpocket', operationId: nextOp() });
    expect(result.success ? result.reward > 0n : result.fine >= 0n).toBe(true);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('heist needs a crew of three and pays or fines everyone', async () => {
    const [a, b, c] = [await veteran(), await veteran(), await veteran()];
    for (const user of [a, b, c]) await fund(wallet(user.id), 5_000n);
    const session = await createHeist({ leaderId: a.id, role: 'hacker' });
    await expect(startHeist({ sessionId: session.id, userId: a.id })).rejects.toThrow();
    await joinHeist({ sessionId: session.id, userId: b.id, role: 'driver' });
    await joinHeist({ sessionId: session.id, userId: c.id, role: 'muscle' });
    const result = await startHeist({ sessionId: session.id, userId: a.id });
    expect(result.crew).toHaveLength(3);
    expect((await auditLedger()).ok).toBe(true);
  });
});
