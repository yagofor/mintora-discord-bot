import { loans, users } from '@mintora/db';
import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { AppError, ValidationError } from '../errors.js';
import { affordable, registerIncomeDeduction } from '../income/index.js';
import { bank, claimOperation, getUserBalances, post, sys, wallet } from '../ledger/index.js';
import { bankRates, price } from '../monetary/index.js';
import { notify } from '../ports/notifier.js';
import { isUnlocked } from '../progression/levels.js';
import { incStat } from '../progression/stats.js';
import { setting } from '../settings/index.js';
import { isBankrupt, lockUser, userLocale } from '../users/index.js';
import { mulRate } from '../util/money.js';

/**
 * Loans: the bank lends treasury money at the policy rate plus a risk
 * premium that depends on the credit score (300–850). Late payers get part
 * of every income garnished; defaulters lose their cash and go bankrupt.
 */

export const TERMS = Object.freeze([3, 7, 14]);
export const SCORE_MIN = 300;
export const SCORE_MAX = 850;
const ACTIVE = ['active', 'overdue'];

export const clampScore = (score) => Math.max(SCORE_MIN, Math.min(SCORE_MAX, Math.round(score)));

/** Risk premium (%/day) from the credit score: 850 → 0, 300 → max. */
export function riskPremium(score) {
  const ratio = (SCORE_MAX - clampScore(score)) / (SCORE_MAX - SCORE_MIN);
  return ratio * setting('loans').maxRiskPremium;
}

export const loanRate = (score) => bankRates().loanBase + riskPremium(score);

/** Maximum principal for a user (real terms scaled by CPI). */
export function creditLimit(user) {
  const cfg = setting('loans');
  const scoreFactor = 0.25 + ((clampScore(user.creditScore) - SCORE_MIN) / (SCORE_MAX - SCORE_MIN)) * 1.75;
  const levelFactor = 1 + user.level * 0.2;
  const worthFactor = 1 + Math.min(4, Number(user.netWorth ?? 0n) / Math.max(1, Number(price(500_000))));
  return price(cfg.baseLimit * scoreFactor * levelFactor * worthFactor);
}

export async function activeLoan(executor, userId) {
  const db = executor ?? getDb();
  const [row] = await db
    .select()
    .from(loans)
    .where(and(eq(loans.userId, String(userId)), inArray(loans.status, ACTIVE)))
    .limit(1);
  return row ?? null;
}

/** Total repayment estimate for a new loan (simple daily interest). */
export function loanOffer(user, amount, termDays) {
  const rate = loanRate(user.creditScore);
  const interest = mulRate(amount, (rate / 100) * termDays);
  return { amount, termDays, rate, interest, total: amount + interest, limit: creditLimit(user) };
}

export async function takeLoan({ userId, amount, termDays, operationId }) {
  if (!TERMS.includes(termDays)) throw new ValidationError('errors:invalid_input');
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'loan', userId);
    const user = await lockUser(tx, userId);
    if (!isUnlocked(user, 'loans'))
      throw new AppError('common:level_locked', { level: setting('loans').minLevel, current: user.level });
    if (isBankrupt(user)) throw new AppError('errors:bankrupt', { until: user.bankruptUntil });
    if (await activeLoan(tx, user.id)) throw new AppError('bank:loan.already');
    const offer = loanOffer(user, amount, termDays);
    if (amount > offer.limit) throw new AppError('bank:loan.over_limit', { limit: offer.limit });
    const principal = await affordable(tx, amount);
    const [loan] = await tx
      .insert(loans)
      .values({
        userId: user.id,
        principal,
        outstanding: principal,
        rate: offer.rate,
        termDays,
        dueAt: new Date(Date.now() + termDays * 86_400_000),
      })
      .returning();
    await post(
      tx,
      [
        {
          from: sys('treasury'),
          to: wallet(user.id),
          amount: principal,
          type: 'loan',
          meta: { loan: loan.id },
        },
      ],
      {
        userId: user.id,
      },
    );
    await incStat(tx, user.id, 'loans_taken', 1);
    return { loan, offer };
  });
}

async function closeIfPaid(tx, loan, outstanding, user) {
  if (outstanding > 0n) return false;
  const onTime = loan.status === 'active' && new Date() <= loan.dueAt;
  const early = onTime && new Date() < new Date(loan.dueAt.getTime() - (loan.termDays * 86_400_000) / 2);
  const delta = onTime ? 25 + (early ? 10 : 0) : 5;
  await tx
    .update(loans)
    .set({ status: 'repaid', outstanding: 0n, closedAt: new Date() })
    .where(eq(loans.id, loan.id));
  await tx
    .update(users)
    .set({ creditScore: clampScore(user.creditScore + delta) })
    .where(eq(users.id, user.id));
  await incStat(tx, user.id, onTime ? 'loans_repaid_on_time' : 'loans_repaid_late', 1);
  return true;
}

/** Repays from wallet (and bank if `fromBank`). */
export async function repayLoan({ userId, amount, operationId, fromBank = false }) {
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'repay', userId);
    const user = await lockUser(tx, userId);
    const [loan] = await tx
      .select()
      .from(loans)
      .where(and(eq(loans.userId, user.id), inArray(loans.status, ACTIVE)))
      .for('update');
    if (!loan) throw new AppError('bank:loan.none');
    const payment = amount > loan.outstanding ? loan.outstanding : amount;
    if (payment <= 0n) throw new ValidationError('errors:invalid_amount');
    const source = fromBank ? bank(user.id) : wallet(user.id);
    await post(
      tx,
      [
        {
          from: source,
          to: sys('treasury'),
          amount: payment,
          type: 'loan_repayment',
          meta: { loan: loan.id },
        },
      ],
      {
        userId: user.id,
      },
    );
    const outstanding = loan.outstanding - payment;
    await tx.update(loans).set({ outstanding }).where(eq(loans.id, loan.id));
    const closed = await closeIfPaid(tx, loan, outstanding, user);
    return { loan, payment, outstanding, closed };
  });
}

/* ───────────────────────────── Garnishment hook ───────────────────────────── */

registerIncomeDeduction(async (tx, user, net) => {
  if (net <= 0n) return null;
  const [loan] = await tx
    .select()
    .from(loans)
    .where(and(eq(loans.userId, user.id), eq(loans.status, 'overdue')))
    .for('update');
  if (!loan) return null;
  const share = mulRate(net, setting('loans').garnish);
  const amount = share > loan.outstanding ? loan.outstanding : share;
  if (amount <= 0n) return null;
  return {
    kind: 'garnish',
    amount,
    legs: [
      { from: wallet(user.id), to: sys('treasury'), amount, type: 'loan_garnish', meta: { loan: loan.id } },
    ],
    async after(trx) {
      const outstanding = loan.outstanding - amount;
      await trx.update(loans).set({ outstanding }).where(eq(loans.id, loan.id));
      if (outstanding <= 0n) await closeIfPaid(trx, loan, outstanding, user);
    },
  };
});

/* ───────────────────────────── Worker jobs ───────────────────────────── */

/** Daily interest on outstanding balances. */
export async function accrueLoanInterest({ db = getDb(), now = new Date() } = {}) {
  const list = await db.select().from(loans).where(inArray(loans.status, ACTIVE));
  let count = 0;
  for (const loan of list) {
    const days = Math.floor((now - loan.lastAccrualAt) / 86_400_000);
    if (days < 1) continue;
    const interest = mulRate(loan.outstanding, (loan.rate / 100) * days);
    await db
      .update(loans)
      .set({
        outstanding: sql`${loans.outstanding} + ${interest}`,
        interestPaid: sql`${loans.interestPaid} + ${interest}`,
        lastAccrualAt: new Date(loan.lastAccrualAt.getTime() + days * 86_400_000),
      })
      .where(eq(loans.id, loan.id));
    count++;
  }
  return count;
}

/** Marks late loans overdue and defaults loans past the grace period. */
export async function processOverdueLoans({ db = getDb(), now = new Date() } = {}) {
  const cfg = setting('loans');
  const late = await db
    .select()
    .from(loans)
    .where(and(eq(loans.status, 'active'), lte(loans.dueAt, now)));
  for (const loan of late) {
    await db.transaction(async (tx) => {
      await tx.update(loans).set({ status: 'overdue' }).where(eq(loans.id, loan.id));
      const user = await lockUser(tx, loan.userId);
      await tx
        .update(users)
        .set({ creditScore: clampScore(user.creditScore - 50) })
        .where(eq(users.id, user.id));
    });
    const [user] = await db.select().from(users).where(eq(users.id, loan.userId));
    await notify('loan_overdue', {
      userId: loan.userId,
      locale: userLocale(user),
      loan,
      graceDays: cfg.graceDays,
    });
  }

  const graceCutoff = new Date(now.getTime() - cfg.graceDays * 86_400_000);
  const defaulted = await db
    .select()
    .from(loans)
    .where(and(eq(loans.status, 'overdue'), lte(loans.dueAt, graceCutoff)));
  for (const loan of defaulted) {
    const result = await db.transaction(async (tx) => {
      const user = await lockUser(tx, loan.userId);
      const balances = await getUserBalances(tx, user.id);
      let remaining = loan.outstanding;
      const legs = [];
      for (const [kind, balance] of [
        ['bank', balances.bank],
        ['wallet', balances.wallet],
      ]) {
        const take = balance > remaining ? remaining : balance;
        if (take > 0n) {
          legs.push({
            from: { user: user.id, kind },
            to: sys('treasury'),
            amount: take,
            type: 'loan_seizure',
            meta: { loan: loan.id },
          });
          remaining -= take;
        }
      }
      if (legs.length) await post(tx, legs, { userId: user.id });
      await tx
        .update(loans)
        .set({ status: 'defaulted', outstanding: remaining, closedAt: new Date() })
        .where(eq(loans.id, loan.id));
      await tx
        .update(users)
        .set({
          creditScore: clampScore(user.creditScore - 150),
          bankruptUntil: new Date(now.getTime() + 7 * 86_400_000),
        })
        .where(eq(users.id, user.id));
      await incStat(tx, user.id, 'loans_defaulted', 1);
      return { user, seized: loan.outstanding - remaining, writtenOff: remaining };
    });
    await notify('loan_default', {
      userId: loan.userId,
      locale: userLocale(result.user),
      seized: result.seized,
      writtenOff: result.writtenOff,
    });
  }
  return { overdue: late.length, defaulted: defaulted.length };
}
