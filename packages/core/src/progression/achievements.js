import { userAchievements } from '@mintora/db';
import { and, eq, gt, gte, sql } from 'drizzle-orm';
import { ACHIEVEMENTS, getAchievement, TIER_REWARDS, TOTAL_TIERS } from '../content/achievements.js';
import { getDb } from '../db.js';
import { affordable } from '../income/index.js';
import { post, sys, wallet } from '../ledger/index.js';
import { reward } from '../monetary/index.js';
import { lockUser } from '../users/index.js';
import { grantBadge } from './cosmetics.js';
import { addXp } from './levels.js';
import { getStats } from './stats.js';

/**
 * Achievement tiers are recorded when a stat crosses a threshold (see
 * tracking.js); rewards are paid right after the interaction by
 * `payAchievementRewards`, outside of the original transaction.
 */

export { TOTAL_TIERS };

export async function achievementBoard(userId, { db = getDb() } = {}) {
  const rows = await db
    .select()
    .from(userAchievements)
    .where(eq(userAchievements.userId, String(userId)));
  const byKey = Object.fromEntries(rows.map((row) => [row.achievementKey, row]));
  const stats = await getStats(db, userId, [...new Set(ACHIEVEMENTS.map((achievement) => achievement.stat))]);
  const families = ACHIEVEMENTS.map((achievement) => {
    const tier = byKey[achievement.key]?.tier ?? 0;
    return {
      ...achievement,
      tier,
      maxTier: achievement.tiers.length,
      value: Number(stats[achievement.stat] ?? 0),
      next: achievement.tiers[tier] ?? null,
      previous: tier > 0 ? achievement.tiers[tier - 1] : 0,
      unlockedAt: byKey[achievement.key]?.unlockedAt ?? null,
    };
  });
  return { families, unlocked: families.reduce((sum, family) => sum + family.tier, 0), total: TOTAL_TIERS };
}

/**
 * Pays every unlocked-but-unpaid tier (coins + XP, badge on the last tier).
 * @returns {Promise<Array<{ key: string, tier: number, coins: bigint, xp: number, badge: string | null }>>}
 */
export async function payAchievementRewards(userId, { db = getDb() } = {}) {
  const pending = await db
    .select({ key: userAchievements.achievementKey })
    .from(userAchievements)
    .where(
      and(
        eq(userAchievements.userId, String(userId)),
        gt(userAchievements.tier, userAchievements.claimedTier),
      ),
    );
  if (!pending.length) return [];
  return db.transaction(async (tx) => {
    const user = await lockUser(tx, userId);
    const rows = await tx
      .select()
      .from(userAchievements)
      .where(
        and(
          eq(userAchievements.userId, user.id),
          sql`${userAchievements.tier} > ${userAchievements.claimedTier}`,
        ),
      )
      .for('update');
    const paid = [];
    let xpTotal = 0;
    for (const row of rows) {
      const achievement = getAchievement(row.achievementKey);
      if (!achievement) continue;
      for (let tier = row.claimedTier + 1; tier <= Math.min(row.tier, achievement.tiers.length); tier++) {
        const value = TIER_REWARDS[tier - 1] ?? TIER_REWARDS.at(-1);
        const coins = await affordable(tx, reward(value.coins), { allowZero: true });
        if (coins > 0n) {
          await post(
            tx,
            [
              {
                from: sys('treasury'),
                to: wallet(user.id),
                amount: coins,
                type: 'achievement_reward',
                meta: { key: achievement.key, tier },
              },
            ],
            {
              userId: user.id,
            },
          );
        }
        const badge =
          tier === achievement.tiers.length && (await grantBadge(tx, user.id, achievement.key))
            ? achievement.key
            : null;
        xpTotal += value.xp;
        paid.push({ key: achievement.key, icon: achievement.icon, tier, coins, xp: value.xp, badge });
      }
      await tx
        .update(userAchievements)
        .set({ claimedTier: row.tier })
        .where(
          and(eq(userAchievements.userId, user.id), eq(userAchievements.achievementKey, row.achievementKey)),
        );
    }
    if (xpTotal) await addXp(tx, user.id, xpTotal, { source: 'achievements' });
    return paid;
  });
}

/** Achievements unlocked since a moment (panel / profile highlights). */
export async function achievementsSince(userId, since, { db = getDb() } = {}) {
  return db
    .select()
    .from(userAchievements)
    .where(and(eq(userAchievements.userId, String(userId)), gte(userAchievements.unlockedAt, since)));
}
