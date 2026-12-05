import { deposits, users } from '@mintora/db';
import { and, eq, lte, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { AppError, ValidationError } from '../errors.js';
import { affordable } from '../income/index.js';
import { bank, claimOperation, getUserBalances, post, sys } from '../ledger/index.js';
import { bankRates, price } from '../monetary/index.js';
import { notify } from '../ports/notifier.js';
import { isUnlocked } from '../progression/levels.js';
import { incStat } from '../progression/stats.js';
import { setting } from '../settings/index.js';
import { lockUser, userLocale } from '../users/index.js';
import { mulRate } from '../util/money.js';
import { capacityOf } from './bank.js';

/**
 * Bank interest and term deposits. Daily interest is paid on the bank
 * balance up to capacity; term deposits lock money for a higher fixed rate.
 */

export const TERM_OPTIONS = Object.freeze([3, 7, 14]);

export function termRate(days) {
  const multiplier = setting('bank').termMultipliers[days] ?? 1;
  return bankRates().deposit * multiplier;
}

export async function openDeposit({ userId, amount, termDays, operationId }) {
  if (!TERM_OPTIONS.includes(termDays)) throw new ValidationError('errors:invalid_input');
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'term_deposit', userId);
    const user = await lockUser(tx, userId);
    if (!isUnlocked(user, 'deposits'))
      throw new AppError('common:level_locked', { level: 15, current: user.level });
    const minimum = price(setting('bank').minDeposit);
    if (amount < minimum) throw new AppError('errors:minimum_amount', { min: minimum });
    // Term deposits share the bank capacity: without this cap, moving money
    // bank → deposit frees bank room again and the treasury pays risk-free
    // interest on an unbounded principal.
    const capacity = await capacityOf(tx, user);
    const [locked] = await tx
      .select({ total: sql`COALESCE(SUM(${deposits.principal}), 0)` })
      .from(deposits)
      .where(and(eq(deposits.userId, user.id), eq(deposits.status, 'active')));
    const room = capacity - BigInt(locked?.total ?? 0);
    if (amount > room)
      throw new AppError('economy:bank.term_full', { capacity, room: room > 0n ? room : 0n });
    const rate = termRate(termDays);
    await post(tx, [{ from: bank(user.id), to: sys('deposits'), amount, type: 'term_deposit_open' }], {
      userId: user.id,
    });
    const [row] = await tx
      .insert(deposits)
      .values({
        userId: user.id,
        principal: amount,
        rate,
        termDays,
        maturesAt: new Date(Date.now() + termDays * 86_400_000),
      })
      .returning();
    await incStat(tx, user.id, 'term_deposits', 1);
    return { deposit: row, expected: mulRate(amount, (rate / 100) * termDays) };
  });
}

export async function listDeposits(executor, userId) {
  const db = executor ?? getDb();
  return db
    .select()
    .from(deposits)
    .where(and(eq(deposits.userId, String(userId)), eq(deposits.status, 'active')))
    .orderBy(deposits.maturesAt);
}

/** Breaks a term deposit early: principal minus a penalty, no interest. */
export async function breakDeposit({ userId, depositId, operationId }) {
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'term_break', userId);
    const [row] = await tx
      .select()
      .from(deposits)
      .where(
        and(
          eq(deposits.id, Number(depositId)),
          eq(deposits.userId, String(userId)),
          eq(deposits.status, 'active'),
        ),
      )
      .for('update');
    if (!row) throw new AppError('errors:not_found');
    const penalty = mulRate(row.principal, setting('bank').earlyBreakPenalty);
    const payout = row.principal - penalty;
    await post(
      tx,
      [
        { from: sys('deposits'), to: bank(row.userId), amount: payout, type: 'term_deposit_break' },
        { from: sys('deposits'), to: sys('treasury'), amount: penalty, type: 'term_deposit_penalty' },
      ],
      { userId: row.userId },
    );
    await tx
      .update(deposits)
      .set({ status: 'broken', payout, closedAt: new Date() })
      .where(eq(deposits.id, row.id));
    return { deposit: row, payout, penalty };
  });
}

/** Worker: pays matured deposits (principal from escrow + interest from the treasury). */
export async function matureDeposits({ db = getDb(), now = new Date() } = {}) {
  const due = await db
    .select()
    .from(deposits)
    .where(and(eq(deposits.status, 'active'), lte(deposits.maturesAt, now)));
  for (const row of due) {
    const result = await db.transaction(async (tx) => {
      const interest = await affordable(tx, mulRate(row.principal, (row.rate / 100) * row.termDays), {
        allowZero: true,
      });
      const legs = [
        { from: sys('deposits'), to: bank(row.userId), amount: row.principal, type: 'term_deposit_close' },
      ];
      if (interest > 0n)
        legs.push({ from: sys('treasury'), to: bank(row.userId), amount: interest, type: 'interest_term' });
      await post(tx, legs, { userId: row.userId });
      await tx
        .update(deposits)
        .set({ status: 'matured', payout: row.principal + interest, closedAt: now })
        .where(eq(deposits.id, row.id));
      await incStat(tx, row.userId, 'interest_earned', Number(interest));
      return { interest };
    });
    const [user] = await db.select().from(users).where(eq(users.id, row.userId));
    await notify('deposit_matured', {
      userId: row.userId,
      locale: userLocale(user),
      principal: row.principal,
      interest: result.interest,
    });
  }
  return due.length;
}

/** Worker (daily): interest on bank balances up to capacity. */
export async function payBankInterest({ db = getDb() } = {}) {
  const rate = bankRates().deposit;
  if (rate <= 0) return { paid: 0, total: 0n };
  const holders = await db.execute(
    sql`SELECT owner_id FROM accounts WHERE owner_type = 'user' AND kind = 'bank' AND balance > 0`,
  );
  let paid = 0;
  let total = 0n;
  for (const row of holders.rows) {
    const amount = await db.transaction(async (tx) => {
      const [user] = await tx
        .select()
        .from(users)
        .where(and(eq(users.id, row.owner_id), eq(users.frozen, false)));
      if (!user) return 0n;
      const { bank: balance } = await getUserBalances(tx, user.id);
      const capacity = await capacityOf(tx, user);
      const base = balance < capacity ? balance : capacity;
      const interest = await affordable(tx, mulRate(base, rate / 100), { allowZero: true });
      if (interest <= 0n) return 0n;
      await post(tx, [{ from: sys('treasury'), to: bank(user.id), amount: interest, type: 'interest' }], {
        userId: user.id,
      });
      await incStat(tx, user.id, 'interest_earned', Number(interest));
      return interest;
    });
    if (amount > 0n) {
      paid++;
      total += amount;
    }
  }
  return { paid, total };
}
