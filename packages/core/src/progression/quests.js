import { userQuests, users } from '@mintora/db';
import { and, asc, eq, gte, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { excludedUntil } from '../casino/limits.js';
import { DAILY_QUESTS, getQuest, QUESTS, WEEKLY_QUESTS } from '../content/quests.js';
import { advisoryXactLock, getDb } from '../db.js';
import { AppError } from '../errors.js';
import { affordable } from '../income/index.js';
import { addItem } from '../items/index.js';
import { claimOperation, post, sys, wallet } from '../ledger/index.js';
import { price, reward } from '../monetary/index.js';
import { setting } from '../settings/index.js';
import { lockUser } from '../users/index.js';
import { random } from '../util/random.js';
import { nextDayStart, nextWeekStart } from '../util/time.js';
import { addXp, isUnlocked } from './levels.js';
import { addSeasonXp } from './season.js';
import { incStat } from './stats.js';
import { questPeriodKeys } from './tracking.js';

/**
 * Daily (3) and weekly (1) quests. Quests are handed out lazily on the first
 * interaction of a period, progress through stat counters and are claimed
 * manually (completed quests never expire). One free reroll per period.
 */

export { questPeriodKeys };

const periodKeyOf = (period, keys) => (period === 'daily' ? keys.daily : keys.weekly);

function eligible(user, template) {
  if (template.feature) {
    if (setting('features')[template.feature] === false) return false;
    if (!isUnlocked(user, template.feature)) return false;
  }
  if (template.gambling && excludedUntil(user.settings?.casino)) return false;
  return true;
}

/** Weighted pick without replacement; never two quests on the same stat. */
export function pickTemplates(user, period, count, { exclude = [], rng = random } = {}) {
  const usedStats = new Set(exclude.map((key) => getQuest(key)?.stat));
  let pool = QUESTS.filter(
    (quest) => quest.period === period && !exclude.includes(quest.key) && eligible(user, quest),
  );
  const picked = [];
  while (picked.length < count && pool.length) {
    const fresh = pool.filter((quest) => !usedStats.has(quest.stat));
    const candidates = fresh.length ? fresh : pool;
    const total = candidates.reduce((sum, quest) => sum + quest.weight, 0);
    let roll = rng() * total;
    let choice = candidates[candidates.length - 1];
    for (const quest of candidates) {
      roll -= quest.weight;
      if (roll < 0) {
        choice = quest;
        break;
      }
    }
    picked.push(choice);
    usedStats.add(choice.stat);
    pool = pool.filter((quest) => quest.key !== choice.key);
  }
  return picked;
}

/** Concrete quest row (target and reward rolled once, money targets indexed). */
export function buildQuest(userId, template, periodKey, rng = random) {
  const step = template.step ?? 1;
  const steps = Math.floor((template.max - template.min) / step);
  const realTarget = template.min + step * Math.floor(rng() * (steps + 1));
  const target = template.money ? Number(price(realTarget)) : realTarget;
  return {
    userId: String(userId),
    questKey: template.key,
    period: template.period,
    periodKey,
    progress: 0,
    target: Math.max(1, target),
    reward: {
      coins: Math.round(template.coins * realTarget),
      xp: Math.round(template.xp * realTarget),
      season: template.season,
      item: template.item ?? null,
    },
  };
}

/** Hands out missing quests for the current periods; returns them. */
export async function ensureQuests(userId, { db = getDb(), now = new Date() } = {}) {
  const keys = questPeriodKeys(now);
  return db.transaction(async (tx) => {
    await advisoryXactLock(tx, `quests:${userId}`);
    const current = await tx
      .select()
      .from(userQuests)
      .where(
        and(eq(userQuests.userId, String(userId)), inArray(userQuests.periodKey, [keys.daily, keys.weekly])),
      );
    const missingDaily = !current.some((quest) => quest.periodKey === keys.daily);
    const missingWeekly = !current.some((quest) => quest.periodKey === keys.weekly);
    if (!missingDaily && !missingWeekly) return current;
    const [user] = await tx
      .select()
      .from(users)
      .where(eq(users.id, String(userId)));
    if (!user) return current;
    const rows = [];
    if (missingDaily)
      for (const template of pickTemplates(user, 'daily', DAILY_QUESTS))
        rows.push(buildQuest(user.id, template, keys.daily));
    if (missingWeekly)
      for (const template of pickTemplates(user, 'weekly', WEEKLY_QUESTS))
        rows.push(buildQuest(user.id, template, keys.weekly));
    if (rows.length) await tx.insert(userQuests).values(rows).onConflictDoNothing();
    return tx
      .select()
      .from(userQuests)
      .where(
        and(eq(userQuests.userId, String(userId)), inArray(userQuests.periodKey, [keys.daily, keys.weekly])),
      );
  });
}

const rerollFlag = (period) => (period === 'daily' ? 'questRerollDaily' : 'questRerollWeekly');

/** Everything `/quests` shows. */
export async function questBoard(userId, { db = getDb(), now = new Date() } = {}) {
  const keys = questPeriodKeys(now);
  const current = await ensureQuests(userId, { db, now });
  const unclaimed = await db
    .select()
    .from(userQuests)
    .where(
      and(
        eq(userQuests.userId, String(userId)),
        isNotNull(userQuests.completedAt),
        isNull(userQuests.claimedAt),
      ),
    )
    .orderBy(asc(userQuests.id));
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, String(userId)));
  const flags = user?.flags ?? {};
  const sort = (list) => [...list].sort((a, b) => a.id - b.id);
  return {
    daily: sort(current.filter((quest) => quest.periodKey === keys.daily)),
    weekly: sort(current.filter((quest) => quest.periodKey === keys.weekly)),
    older: unclaimed.filter((quest) => quest.periodKey !== keys.daily && quest.periodKey !== keys.weekly),
    claimable: unclaimed.length,
    rerolls: {
      daily: flags[rerollFlag('daily')] !== keys.daily,
      weekly: flags[rerollFlag('weekly')] !== keys.weekly,
    },
    resets: { daily: nextDayStart(now), weekly: nextWeekStart(now) },
  };
}

/** Pays every completed, unclaimed quest. */
export async function claimQuests({ userId, operationId, db = getDb() }) {
  return db.transaction(async (tx) => {
    await claimOperation(tx, operationId, 'quests', userId);
    const user = await lockUser(tx, userId);
    const quests = await tx
      .select()
      .from(userQuests)
      .where(
        and(eq(userQuests.userId, user.id), isNotNull(userQuests.completedAt), isNull(userQuests.claimedAt)),
      )
      .for('update');
    if (!quests.length) throw new AppError('progress:quests.nothing_to_claim');
    let coins = 0n;
    let xp = 0;
    let season = 0;
    const items = [];
    for (const quest of quests) {
      const value = quest.reward ?? {};
      if (value.coins) coins += reward(value.coins);
      xp += value.xp ?? 0;
      season += value.season ?? 0;
      if (value.item) items.push(value.item);
    }
    const paid = await affordable(tx, coins, { allowZero: true });
    if (paid > 0n)
      await post(tx, [{ from: sys('treasury'), to: wallet(user.id), amount: paid, type: 'quest_reward' }], {
        userId: user.id,
      });
    for (const item of items) await addItem(tx, user.id, item, 1);
    if (season) await addSeasonXp(tx, user.id, season);
    const xpResult = xp ? await addXp(tx, user.id, xp, { source: 'quests' }) : null;
    await tx
      .update(userQuests)
      .set({ claimedAt: new Date() })
      .where(
        inArray(
          userQuests.id,
          quests.map((quest) => quest.id),
        ),
      );
    await incStat(tx, user.id, 'quests_completed', quests.length);
    return { count: quests.length, coins: paid, xp: xpResult, season, items };
  });
}

/** Replaces an unfinished quest of the current period (one free reroll per period). */
export async function rerollQuest({ userId, questId, db = getDb(), now = new Date() }) {
  const keys = questPeriodKeys(now);
  return db.transaction(async (tx) => {
    const user = await lockUser(tx, userId);
    const [quest] = await tx
      .select()
      .from(userQuests)
      .where(and(eq(userQuests.id, Number(questId)), eq(userQuests.userId, user.id)))
      .for('update');
    if (!quest || quest.periodKey !== periodKeyOf(quest.period, keys))
      throw new AppError('progress:quests.not_found');
    if (quest.completedAt) throw new AppError('progress:quests.already_done');
    const flag = rerollFlag(quest.period);
    if ((user.flags ?? {})[flag] === quest.periodKey) throw new AppError('progress:quests.reroll_used');
    const siblings = await tx
      .select()
      .from(userQuests)
      .where(and(eq(userQuests.userId, user.id), eq(userQuests.periodKey, quest.periodKey)));
    const [template] = pickTemplates(user, quest.period, 1, {
      exclude: siblings.map((entry) => entry.questKey),
    });
    if (!template) throw new AppError('progress:quests.no_alternative');
    await tx.delete(userQuests).where(eq(userQuests.id, quest.id));
    const [created] = await tx
      .insert(userQuests)
      .values(buildQuest(user.id, template, quest.periodKey))
      .returning();
    await tx
      .update(users)
      .set({ flags: sql`${users.flags} || ${JSON.stringify({ [flag]: quest.periodKey })}::jsonb` })
      .where(eq(users.id, user.id));
    return created;
  });
}

/** Quests completed since `since` and not yet claimed (for notices). */
export async function questsCompletedSince(userId, since, { db = getDb() } = {}) {
  return db
    .select()
    .from(userQuests)
    .where(
      and(
        eq(userQuests.userId, String(userId)),
        gte(userQuests.completedAt, since),
        isNull(userQuests.claimedAt),
      ),
    );
}
