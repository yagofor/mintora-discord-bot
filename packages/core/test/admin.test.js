import { auditLogs, cooldowns, transactions } from '@mintora/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  adjustBalance,
  dashboardStats,
  grantItem,
  haltCompany,
  listAuditLogs,
  listTransactions,
  liveCursor,
  liveFeed,
  resetCooldowns,
  resolveFlag,
  reverseTransaction,
  revokeItem,
  searchUsers,
  setFrozen,
  updateItem,
  userDetail,
} from '../src/admin/index.js';
import { countItem, getItem } from '../src/items/index.js';
import { auditLedger, getBalance, post, sys, wallet } from '../src/ledger/index.js';
import { flag } from '../src/security/index.js';
import { closeDb, createTestUser, dbAvailable, getDb, resetDatabase } from './helpers.js';

const STAFF = '900000000000000001';

describe.skipIf(!dbAvailable())('panel admin services', () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => closeDb());

  it('adjusts balances through the treasury without minting', async () => {
    const user = await createTestUser();
    const treasury = await getBalance(null, sys('treasury'));
    await adjustBalance({ userId: user.id, amount: 5_000n, reason: 'compensation', actorId: STAFF });
    expect(await getBalance(null, wallet(user.id))).toBe(5_000n);
    await adjustBalance({ userId: user.id, amount: -2_000, reason: 'refund abuse', actorId: STAFF });
    expect(await getBalance(null, wallet(user.id))).toBe(3_000n);
    expect(await getBalance(null, sys('treasury'))).toBe(treasury - 3_000n);
    await expect(
      adjustBalance({ userId: user.id, amount: -10_000, reason: 'too much', actorId: STAFF }),
    ).rejects.toThrow();
    await expect(
      adjustBalance({ userId: user.id, amount: 1, reason: 'x', actorId: STAFF }),
    ).rejects.toThrow();
    const trail = await listAuditLogs({ action: 'user.balance_adjust' });
    expect(trail).toHaveLength(2);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('reverses player transfers but never mints, burns or escrow moves', async () => {
    const sender = await createTestUser();
    const receiver = await createTestUser();
    await getDb().transaction((tx) =>
      post(tx, [{ from: sys('treasury'), to: wallet(sender.id), amount: 10_000n, type: 'test' }]),
    );
    const [pay] = await getDb().transaction((tx) =>
      post(tx, [
        { from: wallet(sender.id), to: wallet(receiver.id), amount: 4_000n, type: 'pay', userId: sender.id },
      ]),
    );
    const { reversalId } = await reverseTransaction({
      transactionId: pay.id,
      reason: 'scam report',
      actorId: STAFF,
    });
    expect(await getBalance(null, wallet(sender.id))).toBe(10_000n);
    expect(await getBalance(null, wallet(receiver.id))).toBe(0n);
    const [original] = await getDb().select().from(transactions).where(eq(transactions.id, pay.id));
    expect(original.reversedById).toBe(reversalId);
    await expect(
      reverseTransaction({ transactionId: pay.id, reason: 'again', actorId: STAFF }),
    ).rejects.toThrow(/already_reversed/);
    await expect(
      reverseTransaction({ transactionId: reversalId, reason: 'reverse the reversal', actorId: STAFF }),
    ).rejects.toThrow(/not_reversible/);
    const [escrow] = await getDb().transaction((tx) =>
      post(tx, [{ from: wallet(sender.id), to: sys('escrow'), amount: 100n, type: 'bet_escrow' }]),
    );
    await expect(
      reverseTransaction({ transactionId: escrow.id, reason: 'nope', actorId: STAFF }),
    ).rejects.toThrow(/not_reversible/);
    // put the escrow back so the ledger audit (escrow = open obligations) holds
    await getDb().transaction((tx) =>
      post(tx, [{ from: sys('escrow'), to: wallet(sender.id), amount: 100n, type: 'bet_refund' }]),
    );
    const listed = await listTransactions({ userId: receiver.id });
    expect(listed.map((row) => row.type)).toEqual(['reversal', 'pay']);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('grants and revokes items, resets cooldowns, freezes accounts', async () => {
    const user = await createTestUser();
    const key = 'wheat';
    expect(getItem(key)).toBeTruthy();
    await grantItem({ userId: user.id, itemKey: key, quantity: 3, reason: 'event prize', actorId: STAFF });
    expect(await countItem(null, user.id, key)).toBe(3);
    await revokeItem({ userId: user.id, itemKey: key, quantity: 2, reason: 'duplicate', actorId: STAFF });
    expect(await countItem(null, user.id, key)).toBe(1);
    await expect(
      revokeItem({ userId: user.id, itemKey: key, quantity: 5, reason: 'too many', actorId: STAFF }),
    ).rejects.toThrow();

    await getDb()
      .insert(cooldowns)
      .values([
        { userId: user.id, key: 'daily', expiresAt: new Date(Date.now() + 60_000) },
        { userId: user.id, key: 'work', expiresAt: new Date(Date.now() + 60_000) },
      ]);
    expect(await resetCooldowns({ userId: user.id, key: 'daily', actorId: STAFF })).toBe(1);
    expect(await resetCooldowns({ userId: user.id, actorId: STAFF })).toBe(1);

    await setFrozen({ userId: user.id, frozen: true, reason: 'investigation', actorId: STAFF });
    const detail = await userDetail(user.id);
    expect(detail.user.frozen).toBe(true);
    expect(detail.inventory.find((row) => row.itemKey === key).quantity).toBe(1);
    expect(detail.audit.map((row) => row.action)).toContain('user.freeze');
    expect(await userDetail('1')).toBeNull();
  });

  it('search, flags, items, stocks and dashboard read models', async () => {
    const user = await createTestUser({ username: 'panel_tester' });
    const found = await searchUsers({ query: 'panel_test' });
    expect(found.users.map((row) => row.id)).toContain(user.id);
    expect((await searchUsers({ query: user.id })).total).toBe(1);

    const raised = await flag(null, { userId: user.id, kind: 'alt_funnel', severity: 1 });
    const resolved = await resolveFlag({ flagId: raised.id, status: 'dismissed', actorId: STAFF });
    expect(resolved.status).toBe('dismissed');

    const edited = await updateItem({
      key: 'wheat',
      patch: { basePrice: 999, inShop: true },
      actorId: STAFF,
    });
    expect(edited.basePrice).toBe(999n);
    expect(edited.customized).toBe(true);
    expect(getItem('wheat').basePrice).toBe(999n);

    const { haltedUntil } = await haltCompany({ ticker: 'mntb', minutes: 5, actorId: STAFF });
    expect(haltedUntil.getTime()).toBeGreaterThan(Date.now());

    const stats = await dashboardStats();
    expect(stats.users).toBeGreaterThanOrEqual(1);
    expect(stats.pending.flags).toBe(0);
    const cursor = await liveCursor();
    await getDb().transaction((tx) =>
      post(tx, [{ from: sys('treasury'), to: wallet(user.id), amount: 77n, type: 'test_feed' }]),
    );
    const feed = await liveFeed({ afterTx: cursor.afterTx });
    expect(feed.transactions.map((row) => row.type)).toEqual(['test_feed']);
    const entries = await getDb().select().from(auditLogs).where(eq(auditLogs.actorId, STAFF));
    expect(entries.map((row) => row.action).sort()).toEqual([
      'item.update',
      'security.flag_dismissed',
      'stocks.halt',
    ]);
    expect(entries.every((row) => row.source === 'panel')).toBe(true);
  });
});
