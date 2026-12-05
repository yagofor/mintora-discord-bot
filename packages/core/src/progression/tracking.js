import { userAchievements, userQuests } from '@mintora/db';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { ACHIEVEMENTS_BY_STAT, tierFor } from '../content/achievements.js';
import { QUEST_KEYS_BY_STAT } from '../content/quests.js';
import { dayKey, weekKey } from '../util/time.js';

/**
 * Reacts to stat changes inside the same transaction: advances open quests
 * that follow the stat and records newly reached achievement tiers. Rewards
 * are paid later (quest claim / achievement payout), so no ledger locks are
 * taken here.
 */

export const questPeriodKeys = (now = new Date()) => ({
  daily: `d:${dayKey(now)}`,
  weekly: `w:${weekKey(now)}`,
});

async function advanceQuests(db, userId, stat, delta) {
  const keys = QUEST_KEYS_BY_STAT[stat];
  if (!keys || delta <= 0) return;
  const periods = questPeriodKeys();
  const step = Math.max(1, Math.round(delta));
  await db
    .update(userQuests)
    .set({
      progress: sql`LEAST(${userQuests.target}, ${userQuests.progress} + ${step}::int)`,
      completedAt: sql`CASE WHEN ${userQuests.progress} + ${step}::int >= ${userQuests.target} THEN now() ELSE NULL END`,
    })
    .where(
      and(
        eq(userQuests.userId, String(userId)),
        inArray(userQuests.questKey, keys),
        inArray(userQuests.periodKey, [periods.daily, periods.weekly]),
        isNull(userQuests.completedAt),
      ),
    );
}

async function unlockAchievements(db, userId, stat, value, previous) {
  const families = ACHIEVEMENTS_BY_STAT[stat];
  if (!families) return;
  for (const achievement of families) {
    const tier = tierFor(achievement, value);
    if (tier === 0) continue;
    if (previous !== undefined && tierFor(achievement, previous) >= tier) continue;
    await db
      .insert(userAchievements)
      .values({ userId: String(userId), achievementKey: achievement.key, tier, unlockedAt: new Date() })
      .onConflictDoUpdate({
        target: [userAchievements.userId, userAchievements.achievementKey],
        set: {
          tier: sql`GREATEST(${userAchievements.tier}, excluded.tier)`,
          unlockedAt: sql`CASE WHEN excluded.tier > ${userAchievements.tier} THEN now() ELSE ${userAchievements.unlockedAt} END`,
        },
      });
  }
}

/**
 * @param {number} value new stat value
 * @param {number} [delta] increment (undefined for max/set updates)
 */
export async function trackStat(db, userId, stat, value, delta) {
  if (delta !== undefined) await advanceQuests(db, userId, stat, delta);
  await unlockAchievements(db, userId, stat, value, delta !== undefined ? value - delta : undefined);
}
