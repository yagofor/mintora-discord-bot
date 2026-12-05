import { users } from '@mintora/db';
import { eq } from 'drizzle-orm';
import { FEATURE_LEVELS } from '../content/levels.js';
import { getCooldowns, useCooldown } from '../cooldowns/index.js';
import { getDb } from '../db.js';
import { AppError, CooldownError } from '../errors.js';
import { affordable, trackWeekly } from '../income/index.js';
import { addItem } from '../items/index.js';
import { claimOperation, post, sys, wallet } from '../ledger/index.js';
import { reward } from '../monetary/index.js';
import { addXp, isUnlocked } from '../progression/levels.js';
import { incStat, maxStat } from '../progression/stats.js';
import { setting } from '../settings/index.js';
import { lockUser } from '../users/index.js';
import { DAY, HOUR } from '../util/time.js';

export const DAILY_COOLDOWN = 20 * HOUR;
export const STREAK_WINDOW = 48 * HOUR;

export const PERIODIC = Object.freeze({
  weekly: { cooldown: 7 * DAY, xp: 150, feature: 'daily' },
  monthly: { cooldown: 30 * DAY, xp: 500, feature: 'monthly' },
});

/** Streak milestone bonuses (crate + multiplier on that day's reward). */
export const STREAK_MILESTONES = Object.freeze([
  { streak: 7, crate: 'crate_common', bonus: 1 },
  { streak: 30, crate: 'crate_rare', bonus: 2 },
  { streak: 100, crate: 'crate_epic', bonus: 3 },
  { streak: 365, crate: 'crate_legendary', bonus: 5 },
]);

export function streakBonus(streak) {
  const cfg = setting('rewards');
  return Math.min(cfg.streakMaxBonus, Math.max(0, streak - 1) * cfg.streakBonus);
}

/** Daily reward with streaks, freezes and milestone crates. */
export async function claimDaily({ userId, operationId, guildId, now = new Date() }) {
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'daily', userId);
    const user = await lockUser(tx, userId);
    if (user.lastDailyAt && now - user.lastDailyAt < DAILY_COOLDOWN) {
      throw new CooldownError(new Date(user.lastDailyAt.getTime() + DAILY_COOLDOWN));
    }
    let streak = 1;
    let freezesUsed = 0;
    if (user.lastDailyAt) {
      const elapsed = now - user.lastDailyAt;
      if (elapsed <= STREAK_WINDOW) streak = user.dailyStreak + 1;
      else {
        const missedDays = Math.ceil((elapsed - STREAK_WINDOW) / DAY);
        if (user.streakFreezes >= missedDays) {
          freezesUsed = missedDays;
          streak = user.dailyStreak + 1;
        }
      }
    }
    const milestone = STREAK_MILESTONES.find((entry) => entry.streak === streak) ?? null;
    const bonus = streakBonus(streak);
    const base = reward(setting('rewards').daily);
    let amount = base + (base * BigInt(Math.round(bonus * 1000))) / 1000n;
    if (milestone) amount *= BigInt(1 + milestone.bonus);
    amount = await affordable(tx, amount);

    await post(
      tx,
      [{ from: sys('treasury'), to: wallet(user.id), amount, type: 'daily', meta: { streak } }],
      {
        userId: user.id,
        guildId,
      },
    );
    await trackWeekly(tx, user.id, amount);
    await tx
      .update(users)
      .set({
        dailyStreak: streak,
        bestStreak: Math.max(user.bestStreak, streak),
        lastDailyAt: now,
        streakFreezes: user.streakFreezes - freezesUsed,
      })
      .where(eq(users.id, user.id));
    if (milestone) await addItem(tx, user.id, milestone.crate, 1);
    await incStat(tx, user.id, 'daily_claims', 1);
    await maxStat(tx, user.id, 'best_streak', streak);
    const xp = await addXp(tx, user.id, 40 + Math.min(streak, 50) * 2, { source: 'daily' });
    return {
      amount,
      base,
      streak,
      bonus,
      milestone,
      freezesUsed,
      previousStreak: user.dailyStreak,
      broken: Boolean(user.lastDailyAt) && streak === 1 && user.dailyStreak > 1,
      nextAt: new Date(now.getTime() + DAILY_COOLDOWN),
      streakExpiresAt: new Date(now.getTime() + STREAK_WINDOW),
      xp,
    };
  });
}

/** Weekly and monthly rewards. */
export async function claimPeriodic({ userId, kind, operationId, guildId }) {
  const config = PERIODIC[kind];
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, kind, userId);
    const user = await lockUser(tx, userId);
    if (!isUnlocked(user, config.feature)) {
      throw new AppError('common:level_locked', {
        level: FEATURE_LEVELS[config.feature],
        current: user.level,
      });
    }
    const expiresAt = await useCooldown(tx, user.id, `reward:${kind}`, config.cooldown);
    const amount = await affordable(tx, reward(setting('rewards')[kind]));
    await post(tx, [{ from: sys('treasury'), to: wallet(user.id), amount, type: kind }], {
      userId: user.id,
      guildId,
    });
    await trackWeekly(tx, user.id, amount);
    await incStat(tx, user.id, `${kind}_claims`, 1);
    const xp = await addXp(tx, user.id, config.xp, { source: kind });
    return { amount, nextAt: expiresAt, xp };
  });
}

/** Timers for the rewards hub. */
export async function rewardStatus(user) {
  const cooldowns = await getCooldowns(null, user.id, ['reward:weekly', 'reward:monthly']);
  const dailyAt = user.lastDailyAt ? new Date(user.lastDailyAt.getTime() + DAILY_COOLDOWN) : null;
  return {
    daily: dailyAt && dailyAt > new Date() ? dailyAt : null,
    weekly: cooldowns['reward:weekly'] ?? null,
    monthly: cooldowns['reward:monthly'] ?? null,
    streak: user.dailyStreak,
    streakAlive: Boolean(user.lastDailyAt) && Date.now() - user.lastDailyAt.getTime() <= STREAK_WINDOW,
    nextBonus: streakBonus(user.dailyStreak + 1),
    freezes: user.streakFreezes,
    monthlyUnlocked: isUnlocked(user, 'monthly'),
  };
}
