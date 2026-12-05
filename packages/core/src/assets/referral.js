import { referrals, users } from '@mintora/db';
import { and, count, eq, isNotNull } from 'drizzle-orm';
import { customAlphabet } from 'nanoid';
import { getDb } from '../db.js';
import { AppError } from '../errors.js';
import { affordable } from '../income/index.js';
import { post, sys, wallet } from '../ledger/index.js';
import { reward } from '../monetary/index.js';
import { notify } from '../ports/notifier.js';
import { incStat } from '../progression/stats.js';
import { accountAgeDays, botAgeDays, lockUser, userLocale } from '../users/index.js';

/**
 * Referrals: a new player enters a friend's code within their first week.
 * When the new player reaches level 5 both receive a reward (paid from the
 * treasury). Very new Discord accounts don't trigger rewards (anti-alt).
 */
export const REFERRAL_LEVEL = 5;
export const REFERRAL_WINDOW_DAYS = 7;
export const REFERRAL_REWARD = 5_000;
export const MIN_ACCOUNT_AGE_DAYS = 14;

const code = customAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 8);

export async function ensureReferralCode(userId, { db = getDb() } = {}) {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, String(userId)));
  if (user?.referralCode) return user.referralCode;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const [row] = await db
        .update(users)
        .set({ referralCode: code() })
        .where(eq(users.id, String(userId)))
        .returning();
      return row.referralCode;
    } catch {
      // unique collision — try another code
    }
  }
  throw new Error('could not allocate a unique referral code');
}

export async function useReferralCode({ userId, referralCode, db = getDb() }) {
  const clean = String(referralCode ?? '')
    .trim()
    .toUpperCase();
  return db.transaction(async (tx) => {
    const user = await lockUser(tx, userId);
    if (botAgeDays(user) > REFERRAL_WINDOW_DAYS)
      throw new AppError('assets:referral.errors.too_late', { days: REFERRAL_WINDOW_DAYS });
    const [existing] = await tx.select().from(referrals).where(eq(referrals.referredId, user.id));
    if (existing || user.referredBy) throw new AppError('assets:referral.errors.already');
    const [referrer] = await tx.select().from(users).where(eq(users.referralCode, clean));
    if (!referrer) throw new AppError('assets:referral.errors.unknown');
    if (referrer.id === user.id) throw new AppError('errors:self_target');
    const [cycle] = await tx
      .select()
      .from(referrals)
      .where(and(eq(referrals.referredId, referrer.id), eq(referrals.referrerId, user.id)));
    if (cycle) throw new AppError('assets:referral.errors.cycle');
    await tx.insert(referrals).values({ referredId: user.id, referrerId: referrer.id });
    await tx.update(users).set({ referredBy: referrer.id }).where(eq(users.id, user.id));
    return { referrer };
  });
}

/** Called inside `addXp` when a player reaches the referral level. */
export async function rewardReferral(tx, userId) {
  const [row] = await tx
    .select()
    .from(referrals)
    .where(eq(referrals.referredId, String(userId)))
    .for('update');
  if (!row || row.rewardedAt) return null;
  const [referred] = await tx
    .select()
    .from(users)
    .where(eq(users.id, String(userId)));
  await tx.update(referrals).set({ rewardedAt: new Date() }).where(eq(referrals.referredId, row.referredId));
  if (!referred || accountAgeDays(referred) < MIN_ACCOUNT_AGE_DAYS) return { skipped: true };
  const amount = await affordable(tx, reward(REFERRAL_REWARD), { allowZero: true });
  if (amount > 0n) {
    await post(
      tx,
      [
        {
          from: sys('treasury'),
          to: wallet(row.referrerId),
          amount,
          type: 'referral_reward',
          meta: { referred: row.referredId },
        },
        {
          from: sys('treasury'),
          to: wallet(row.referredId),
          amount,
          type: 'referral_reward',
          meta: { referrer: row.referrerId },
        },
      ],
      { userId: row.referrerId },
    );
  }
  await incStat(tx, row.referrerId, 'referrals_rewarded', 1);
  const [referrer] = await tx.select().from(users).where(eq(users.id, row.referrerId));
  await notify('referral_reward', {
    userId: row.referrerId,
    locale: userLocale(referrer),
    friend: row.referredId,
    amount,
  });
  return { amount, referrerId: row.referrerId };
}

export async function referralOverview(userId, { db = getDb() } = {}) {
  const referralCode = await ensureReferralCode(userId, { db });
  const [{ invited }] = await db
    .select({ invited: count() })
    .from(referrals)
    .where(eq(referrals.referrerId, String(userId)));
  const [{ rewarded }] = await db
    .select({ rewarded: count() })
    .from(referrals)
    .where(and(eq(referrals.referrerId, String(userId)), isNotNull(referrals.rewardedAt)));
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, String(userId)));
  return {
    code: referralCode,
    invited: Number(invited),
    rewarded: Number(rewarded),
    referredBy: user?.referredBy ?? null,
    canUseCode: !user?.referredBy && botAgeDays(user) <= REFERRAL_WINDOW_DAYS,
    reward: reward(REFERRAL_REWARD),
  };
}
