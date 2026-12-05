import { users } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { JOIN_BONUS, VERIFY_MIN_ACCOUNT_DAYS } from '../content/support.js';
import { getDb } from '../db.js';
import { AppError } from '../errors.js';
import { affordable } from '../income/index.js';
import { post, sys, wallet } from '../ledger/index.js';
import { reward } from '../monetary/index.js';
import { accountAgeDays, lockUser } from '../users/index.js';

/**
 * Support-server membership: verification rules and the one-time welcome
 * bonus (paid from the events budget, at most once per player ever).
 */
export function assertCanVerify(user) {
  if (accountAgeDays(user) < VERIFY_MIN_ACCOUNT_DAYS) {
    throw new AppError('support:verify.too_new', { days: VERIFY_MIN_ACCOUNT_DAYS });
  }
}

export async function claimJoinBonus(userId, { db = getDb() } = {}) {
  return db.transaction(async (tx) => {
    const user = await lockUser(tx, userId);
    if (user.flags?.supportBonus) return 0n;
    const amount = await affordable(tx, reward(JOIN_BONUS), { source: sys('events'), allowZero: true });
    if (amount > 0n)
      await post(tx, [{ from: sys('events'), to: wallet(user.id), amount, type: 'support_bonus' }], {
        userId: user.id,
      });
    await tx
      .update(users)
      .set({
        flags: sql`${users.flags} || ${JSON.stringify({ supportBonus: new Date().toISOString() })}::jsonb`,
      })
      .where(eq(users.id, user.id));
    return amount;
  });
}
