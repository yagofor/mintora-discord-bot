import { users } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { TreasuryDepletedError } from '../errors.js';
import { getBalance, post, sys, wallet } from '../ledger/index.js';
import { incStat } from '../progression/stats.js';
import { incomeTax, taxLegs } from '../tax/index.js';
import { weekKey } from '../util/time.js';

/**
 * Every treasury-funded payout goes through here: wages, market sales,
 * business revenue, rewards. It applies income tax, loan garnishment and
 * the treasury austerity cap, and tracks weekly earnings.
 */

/** Hooks that may divert part of the net income (e.g. overdue loan garnishment). */
const deductionHooks = [];
export function registerIncomeDeduction(hook) {
  deductionHooks.push(hook);
}

/** A single payout may never exceed this share of the treasury. */
const MAX_TREASURY_SHARE_PER_PAYOUT = 0.001;

/** Caps a payout to what the treasury can afford. Throws when it can't pay anything. */
export async function affordable(tx, amount, { source = sys('treasury'), allowZero = false } = {}) {
  const balance = await getBalance(tx, source);
  const cap = (balance * BigInt(Math.round(MAX_TREASURY_SHARE_PER_PAYOUT * 1e6))) / 1_000_000n;
  const result = amount < cap ? amount : cap;
  if (result <= 0n && !allowZero) throw new TreasuryDepletedError();
  return result;
}

/** Adds to the weekly earnings counter used by the weekly leaderboard. */
export async function trackWeekly(tx, userId, amount) {
  if (amount <= 0n) return;
  const key = weekKey();
  await tx
    .update(users)
    .set({
      weeklyEarned: sql`CASE WHEN ${users.weekKey} = ${key} THEN ${users.weeklyEarned} + ${amount} ELSE ${amount} END`,
      weekKey: key,
    })
    .where(eq(users.id, String(userId)));
}

/**
 * Pays income from the treasury (or another system account) to a wallet.
 * @param {any} tx
 * @param {{ user: any, gross: bigint, type: string, taxable?: boolean, meta?: object, source?: any,
 *           guildId?: string, operationId?: string, cap?: boolean }} input
 */
export async function payIncome(
  tx,
  {
    user,
    gross,
    type,
    taxable = true,
    meta = {},
    source = sys('treasury'),
    guildId,
    operationId,
    cap = true,
  },
) {
  const amount = cap ? await affordable(tx, gross, { source }) : gross;
  const tax = taxable ? incomeTax(amount, user.netWorth) : 0n;
  const legs = [
    { from: source, to: wallet(user.id), amount, type, userId: user.id, meta },
    ...taxLegs(wallet(user.id), tax, 'tax_income', { source: type }),
  ];
  let net = amount - tax;
  const deductions = [];
  for (const hook of deductionHooks) {
    const deduction = await hook(tx, user, net);
    if (deduction && deduction.amount > 0n) {
      legs.push(...deduction.legs);
      net -= deduction.amount;
      deductions.push(deduction);
    }
  }
  await post(tx, legs, { userId: user.id, guildId, operationId });
  for (const deduction of deductions) await deduction.after?.(tx);
  await trackWeekly(tx, user.id, net);
  if (tax > 0n) await incStat(tx, user.id, 'taxes_paid', Number(tax));
  return { requested: gross, gross: amount, tax, net, capped: amount < gross, deductions };
}
