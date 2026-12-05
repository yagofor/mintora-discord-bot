import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { deposit, withdraw } from '../src/economy/bank.js';
import { claimDaily, claimPeriodic } from '../src/economy/rewards.js';
import { previewTransfer, sendMoney } from '../src/economy/transfer.js';
import { CooldownError, InsufficientFundsError } from '../src/errors.js';
import { auditLedger, getUserBalances, post, sys, wallet } from '../src/ledger/index.js';
import { addXp } from '../src/progression/levels.js';
import { getUser, updateUser } from '../src/users/index.js';
import { closeDb, createTestUser, dbAvailable, getDb, resetDatabase } from './helpers.js';

const fund = (userId, amount) =>
  getDb().transaction((tx) =>
    post(tx, [{ from: sys('treasury'), to: wallet(userId), amount, type: 'test' }]),
  );

describe.skipIf(!dbAvailable())('economy services', () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => closeDb());

  it('daily reward pays from the treasury, grows the streak and enforces the cooldown', async () => {
    const user = await createTestUser();
    const first = await claimDaily({ userId: user.id, operationId: 'd1' });
    expect(first.amount).toBeGreaterThan(0n);
    expect(first.streak).toBe(1);
    await expect(claimDaily({ userId: user.id, operationId: 'd2' })).rejects.toBeInstanceOf(CooldownError);
    // simulate yesterday's claim → streak continues
    await updateUser(null, user.id, { lastDailyAt: new Date(Date.now() - 25 * 3_600_000) });
    const second = await claimDaily({ userId: user.id, operationId: 'd3' });
    expect(second.streak).toBe(2);
    expect(second.amount).toBeGreaterThan(first.amount);
    // missing more than 48h breaks the streak
    await updateUser(null, user.id, { lastDailyAt: new Date(Date.now() - 80 * 3_600_000) });
    const third = await claimDaily({ userId: user.id, operationId: 'd4' });
    expect(third.streak).toBe(1);
    expect(third.broken).toBe(true);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('streak freezes protect a streak', async () => {
    const user = await createTestUser();
    await updateUser(null, user.id, {
      lastDailyAt: new Date(Date.now() - 60 * 3_600_000),
      dailyStreak: 9,
      streakFreezes: 1,
    });
    const result = await claimDaily({ userId: user.id, operationId: 'f1' });
    expect(result.streak).toBe(10);
    expect(result.freezesUsed).toBe(1);
  });

  it('weekly reward uses an atomic cooldown', async () => {
    const user = await createTestUser();
    await claimPeriodic({ userId: user.id, kind: 'weekly', operationId: 'w1' });
    await expect(
      claimPeriodic({ userId: user.id, kind: 'weekly', operationId: 'w2' }),
    ).rejects.toBeInstanceOf(CooldownError);
  });

  it('transfers charge tax on top and respect level requirements', async () => {
    const sender = await createTestUser();
    const recipient = await createTestUser();
    await fund(sender.id, 10_000n);
    await expect(
      sendMoney({ senderId: sender.id, recipientId: recipient.id, amount: 1_000n, operationId: 'p0' }),
    ).rejects.toThrow();
    await updateUser(null, sender.id, { level: 5, createdAt: new Date(Date.now() - 30 * 86_400_000) });
    const preview = await previewTransfer({ sender: await getUser(sender.id), amount: 1_000n });
    expect(preview.tax).toBe(30n);
    const result = await sendMoney({
      senderId: sender.id,
      recipientId: recipient.id,
      amount: 1_000n,
      operationId: 'p1',
    });
    expect(result.tax).toBe(30n);
    expect((await getUserBalances(null, recipient.id)).wallet).toBe(1_000n);
    expect((await getUserBalances(null, sender.id)).wallet).toBe(8_970n);
    const audit = await auditLedger();
    expect(audit.ok).toBe(true);
    expect(audit.supply).toBeLessThan(10_000_000_000n); // part of the tax was burned
  });

  it('bank deposits are capped by capacity and withdrawals need funds', async () => {
    const user = await createTestUser();
    await fund(user.id, 200_000n);
    const result = await deposit({ userId: user.id, amount: 200_000n, operationId: 'b1' });
    expect(result.capped).toBe(true);
    expect(result.amount).toBe(result.capacity);
    await withdraw({ userId: user.id, amount: 1_000n, operationId: 'b2' });
    await expect(
      withdraw({ userId: user.id, amount: 10_000_000n, operationId: 'b3' }),
    ).rejects.toBeInstanceOf(InsufficientFundsError);
  });

  it('xp levels up and grants level rewards', async () => {
    const user = await createTestUser();
    const result = await addXp(null, user.id, 5_000);
    expect(result.levelsGained.length).toBeGreaterThan(3);
    const updated = await getUser(user.id);
    expect(updated.level).toBe(result.level);
    expect((await getUserBalances(null, user.id)).wallet).toBeGreaterThan(0n);
  });
});
