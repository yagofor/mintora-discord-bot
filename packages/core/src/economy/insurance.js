import { insurancePolicies } from '@mintora/db';
import { and, eq, gt, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { AppError } from '../errors.js';
import { affordable } from '../income/index.js';
import { claimOperation, post, sys, wallet } from '../ledger/index.js';
import { price } from '../monetary/index.js';
import { isUnlocked } from '../progression/levels.js';
import { incStat } from '../progression/stats.js';
import { lockUser } from '../users/index.js';
import { mulRate } from '../util/money.js';

/**
 * Insurance policies (7 days). Premiums go to the treasury; claims are paid
 * from the treasury — the central bank acts as the insurer.
 */
export const POLICIES = Object.freeze({
  theft: { coverage: 0.6, premium: (user) => 800 + user.level * 120 },
  business: { coverage: 1, premium: (user) => 4_000 + user.level * 300 },
});

export const POLICY_DAYS = 7;

export function premiumOf(user, type) {
  return price(POLICIES[type].premium(user));
}

export async function activePolicy(executor, userId, type) {
  const db = executor ?? getDb();
  const [row] = await db
    .select()
    .from(insurancePolicies)
    .where(
      and(
        eq(insurancePolicies.userId, String(userId)),
        eq(insurancePolicies.type, type),
        eq(insurancePolicies.status, 'active'),
        gt(insurancePolicies.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Buys or extends a policy by 7 days. */
export async function buyPolicy({ userId, type, operationId }) {
  if (!POLICIES[type]) throw new AppError('errors:invalid_input');
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'insurance', userId);
    const user = await lockUser(tx, userId);
    if (!isUnlocked(user, 'insurance'))
      throw new AppError('common:level_locked', { level: 10, current: user.level });
    const premium = premiumOf(user, type);
    await post(
      tx,
      [
        {
          from: wallet(user.id),
          to: sys('treasury'),
          amount: premium,
          type: 'insurance_premium',
          meta: { type },
        },
      ],
      {
        userId: user.id,
      },
    );
    const current = await activePolicy(tx, user.id, type);
    if (current) {
      const [row] = await tx
        .update(insurancePolicies)
        .set({ expiresAt: new Date(current.expiresAt.getTime() + POLICY_DAYS * 86_400_000), premium })
        .where(eq(insurancePolicies.id, current.id))
        .returning();
      return { policy: row, premium, extended: true };
    }
    const [row] = await tx
      .insert(insurancePolicies)
      .values({
        userId: user.id,
        type,
        coverage: POLICIES[type].coverage,
        premium,
        expiresAt: new Date(Date.now() + POLICY_DAYS * 86_400_000),
      })
      .returning();
    await incStat(tx, user.id, 'policies_bought', 1);
    return { policy: row, premium, extended: false };
  });
}

/** Pays an insurance claim inside an existing transaction. Returns the amount paid. */
export async function claimInsurance(tx, { userId, type, loss, meta = {} }) {
  const policy = await activePolicy(tx, userId, type);
  if (!policy || loss <= 0n) return 0n;
  const wanted = mulRate(loss, policy.coverage);
  const amount = await affordable(tx, wanted, { allowZero: true });
  if (amount <= 0n) return 0n;
  await post(
    tx,
    [{ from: sys('treasury'), to: wallet(userId), amount, type: 'insurance_claim', meta: { type, ...meta } }],
    { userId },
  );
  await tx
    .update(insurancePolicies)
    .set({
      claims: sql`${insurancePolicies.claims} + 1`,
      claimedTotal: sql`${insurancePolicies.claimedTotal} + ${amount}`,
    })
    .where(eq(insurancePolicies.id, policy.id));
  await incStat(tx, userId, 'insurance_claims', 1);
  return amount;
}
