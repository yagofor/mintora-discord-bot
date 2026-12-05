import { bans, reminders, seasonProgress, seasons, userAchievements, userQuests } from '@mintora/db';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { setCasinoLimits } from '../src/casino/limits.js';
import { ACHIEVEMENTS, TIER_REWARDS, tierFor } from '../src/content/achievements.js';
import { getQuest, QUESTS } from '../src/content/quests.js';
import { SEASON_XP_PER_TIER, tierRewards } from '../src/content/season.js';
import { flushGuildUsers, trackGuildUser } from '../src/guilds/index.js';
import { countItem } from '../src/items/index.js';
import { computeBoard, leaderboardPage, rankOf, refreshLeaderboards } from '../src/leaderboards/index.js';
import { auditLedger, getUserBalances, post, sys, wallet } from '../src/ledger/index.js';
import { achievementBoard, payAchievementRewards } from '../src/progression/achievements.js';
import { addXp } from '../src/progression/levels.js';
import {
  claimQuests,
  ensureQuests,
  pickTemplates,
  questBoard,
  rerollQuest,
} from '../src/progression/quests.js';
import { scheduleReminder, sendDueReminders } from '../src/progression/reminders.js';
import { buyPremium, claimSeasonRewards, rolloverSeason, seasonStatus } from '../src/progression/season.js';
import { getStat, incStat, maxStat } from '../src/progression/stats.js';
import { __setSettingsForTests } from '../src/settings/index.js';
import { getUser, mergeUserJson, updateUser } from '../src/users/index.js';
import { closeDb, createTestUser, dbAvailable, getDb, resetDatabase } from './helpers.js';

let op = 0;
const nextOp = () => `pg-${++op}`;
const fund = (id, amount) =>
  getDb().transaction((tx) => post(tx, [{ from: sys('treasury'), to: wallet(id), amount, type: 'test' }]));
const player = async ({ level = 25, cash = 0n } = {}) => {
  const user = await createTestUser();
  await updateUser(null, user.id, { level, createdAt: new Date(Date.now() - 60 * 86_400_000) });
  if (cash > 0n) await fund(user.id, cash);
  return getUser(user.id);
};
const walletOf = async (id) => (await getUserBalances(null, id)).wallet;
const expectAudit = async () => expect(await auditLedger()).toMatchObject({ ok: true });

describe('progression content', () => {
  it('quest templates are consistent', () => {
    const keys = new Set();
    for (const quest of QUESTS) {
      expect(keys.has(quest.key)).toBe(false);
      keys.add(quest.key);
      expect(['daily', 'weekly']).toContain(quest.period);
      expect(quest.max).toBeGreaterThanOrEqual(quest.min);
      expect(quest.weight).toBeGreaterThan(0);
    }
    expect(QUESTS.filter((quest) => quest.period === 'daily').length).toBeGreaterThanOrEqual(6);
    expect(QUESTS.filter((quest) => quest.period === 'weekly').length).toBeGreaterThanOrEqual(4);
  });

  it('has 60+ achievement tiers with ascending thresholds', () => {
    const tiers = ACHIEVEMENTS.reduce((sum, achievement) => sum + achievement.tiers.length, 0);
    expect(tiers).toBeGreaterThanOrEqual(60);
    for (const achievement of ACHIEVEMENTS) {
      expect(achievement.tiers.length).toBeLessThanOrEqual(TIER_REWARDS.length);
      for (let i = 1; i < achievement.tiers.length; i++)
        expect(achievement.tiers[i]).toBeGreaterThan(achievement.tiers[i - 1]);
    }
    const worker = ACHIEVEMENTS.find((achievement) => achievement.key === 'worker');
    expect(tierFor(worker, 9)).toBe(0);
    expect(tierFor(worker, 100)).toBe(2);
  });

  it('every season tier has a free and a premium reward', () => {
    for (let tier = 1; tier <= 50; tier++) {
      const { free, premium } = tierRewards(tier);
      expect(Object.keys(free).length).toBeGreaterThan(0);
      expect(Object.keys(premium).length).toBeGreaterThan(0);
    }
  });
});

describe.skipIf(!dbAvailable())('progression services', () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => closeDb());

  it('hands out 3 daily + 1 weekly quests once per period, on different stats', async () => {
    const user = await player();
    const first = await ensureQuests(user.id);
    const again = await ensureQuests(user.id);
    expect(first).toHaveLength(4);
    expect(again.map((quest) => quest.id).sort()).toEqual(first.map((quest) => quest.id).sort());
    const daily = first.filter((quest) => quest.period === 'daily');
    expect(daily).toHaveLength(3);
    expect(new Set(daily.map((quest) => getQuest(quest.questKey).stat)).size).toBe(3);
    expect(first.filter((quest) => quest.period === 'weekly')).toHaveLength(1);
    // concurrent first interactions still produce one set
    const other = await player();
    await Promise.all([ensureQuests(other.id), ensureQuests(other.id), ensureQuests(other.id)]);
    const rows = await getDb().select().from(userQuests).where(eq(userQuests.userId, other.id));
    expect(rows).toHaveLength(4);
  });

  it('respects levels, features and casino self-exclusion when picking quests', async () => {
    const rookie = await player({ level: 1 });
    for (let i = 0; i < 30; i++) {
      for (const template of pickTemplates(rookie, 'daily', 3)) {
        expect(['craft', 'sell', 'contracts', 'trade', 'crime', 'explore']).not.toContain(template.key);
      }
    }
    const excluded = await player();
    await setCasinoLimits({ userId: excluded.id, excludeDays: 7 });
    const fresh = await getUser(excluded.id);
    for (let i = 0; i < 30; i++)
      expect(pickTemplates(fresh, 'daily', 3).some((template) => template.gambling)).toBe(false);
    __setSettingsForTests({ features: { crime: false } });
    for (let i = 0; i < 30; i++)
      expect(pickTemplates(fresh, 'daily', 3).some((template) => template.key === 'crime')).toBe(false);
  });

  it('stat increments advance quests; completed quests pay coins, XP, season XP and items', async () => {
    const user = await player();
    const quests = await ensureQuests(user.id);
    const weekly = quests.find((quest) => quest.period === 'weekly');
    // a quest with target ≥ 2 can show partial progress (some quests need a single action)
    const daily =
      quests.find((quest) => quest.period === 'daily' && quest.target >= 2) ??
      quests.find((quest) => quest.period === 'daily');
    const dailyStat = getQuest(daily.questKey).stat;
    let [row] = await getDb().select().from(userQuests).where(eq(userQuests.id, daily.id));
    if (daily.target >= 2) {
      await incStat(null, user.id, dailyStat, daily.target - 1);
      [row] = await getDb().select().from(userQuests).where(eq(userQuests.id, daily.id));
      expect(row.completedAt).toBeNull();
      expect(row.progress).toBe(daily.target - 1);
    }
    await incStat(null, user.id, dailyStat, 50 * daily.target);
    [row] = await getDb().select().from(userQuests).where(eq(userQuests.id, daily.id));
    expect(row.progress).toBe(row.target);
    expect(row.completedAt).not.toBeNull();

    await incStat(null, user.id, getQuest(weekly.questKey).stat, weekly.target);
    const board = await questBoard(user.id);
    expect(board.claimable).toBeGreaterThanOrEqual(2);
    const before = await walletOf(user.id);
    const claimed = await claimQuests({ userId: user.id, operationId: nextOp() });
    expect(claimed.count).toBe(board.claimable);
    expect(claimed.coins).toBeGreaterThan(0n);
    // level-ups from the quest XP may add their own coin rewards on top
    expect(await walletOf(user.id)).toBeGreaterThanOrEqual(before + claimed.coins);
    expect(claimed.xp.gained).toBeGreaterThan(0);
    expect(claimed.season).toBeGreaterThan(0);
    const item = weekly.reward.item;
    if (item) expect(await countItem(null, user.id, item)).toBeGreaterThanOrEqual(1);
    expect((await seasonStatus(user.id)).progress.xp).toBeGreaterThanOrEqual(claimed.season);
    await expect(claimQuests({ userId: user.id, operationId: nextOp() })).rejects.toMatchObject({
      key: 'progress:quests.nothing_to_claim',
    });
    expect(await getStat(null, user.id, 'quests_completed')).toBe(claimed.count);
    await expectAudit();
  });

  it('allows one free reroll per period on unfinished quests', async () => {
    const user = await player();
    const quests = await ensureQuests(user.id);
    const daily = quests.filter((quest) => quest.period === 'daily');
    const replaced = await rerollQuest({ userId: user.id, questId: daily[0].id });
    expect(replaced.periodKey).toBe(daily[0].periodKey);
    expect(daily.map((quest) => quest.questKey)).not.toContain(replaced.questKey);
    await expect(rerollQuest({ userId: user.id, questId: daily[1].id })).rejects.toMatchObject({
      key: 'progress:quests.reroll_used',
    });
    const weekly = quests.find((quest) => quest.period === 'weekly');
    await rerollQuest({ userId: user.id, questId: weekly.id });
    const board = await questBoard(user.id);
    expect(board.daily).toHaveLength(3);
    expect(board.weekly).toHaveLength(1);
    expect(board.rerolls).toEqual({ daily: false, weekly: false });
  });

  it('achievements unlock on thresholds and pay each tier exactly once', async () => {
    const user = await player();
    await incStat(null, user.id, 'shifts', 9);
    expect(await payAchievementRewards(user.id)).toEqual([]);
    await incStat(null, user.id, 'shifts', 95); // 104 → tiers I and II
    const [row] = await getDb()
      .select()
      .from(userAchievements)
      .where(and(eq(userAchievements.userId, user.id), eq(userAchievements.achievementKey, 'worker')));
    expect(row.tier).toBe(2);
    const before = await walletOf(user.id);
    const paid = await payAchievementRewards(user.id);
    expect(paid.map((entry) => entry.tier)).toEqual([1, 2]);
    expect(await walletOf(user.id)).toBeGreaterThanOrEqual(
      before + paid.reduce((sum, entry) => sum + entry.coins, 0n),
    );
    expect(await payAchievementRewards(user.id)).toEqual([]);
    // the last tier also grants the family badge
    await maxStat(null, user.id, 'biggest_win', 50_000_000);
    const highRoller = (await payAchievementRewards(user.id)).filter((entry) => entry.key === 'high_roller');
    expect(highRoller).toHaveLength(4);
    expect(highRoller.at(-1).badge).toBe('high_roller');
    expect((await getUser(user.id)).profile.badges).toContain('high_roller');
    const board = await achievementBoard(user.id);
    expect(board.unlocked).toBeGreaterThanOrEqual(6);
    expect(board.families.find((family) => family.key === 'worker').next).toBe(500);
    await expectAudit();
  });

  it('season: XP mirrors XP gains, tiers are claimable, premium burns half its price', async () => {
    const user = await player({ cash: 1_000_000n });
    const status = await seasonStatus(user.id);
    expect(status.season.number).toBe(1);
    await addXp(null, user.id, 2_600, { source: 'test' });
    const progress = (await seasonStatus(user.id)).progress;
    expect(progress.xp).toBeGreaterThanOrEqual(2 * SEASON_XP_PER_TIER);
    const free = await claimSeasonRewards({ userId: user.id, operationId: nextOp() });
    expect(free.tiers).toBe(Math.floor(progress.xp / SEASON_XP_PER_TIER));
    await expect(claimSeasonRewards({ userId: user.id, operationId: nextOp() })).rejects.toMatchObject({
      key: 'progress:season.nothing_to_claim',
    });

    const supplyBefore = (await auditLedger()).supply;
    const bought = await buyPremium({ userId: user.id, operationId: nextOp() });
    expect((await auditLedger()).supply).toBe(supplyBefore - bought.cost / 2n);
    await expect(buyPremium({ userId: user.id, operationId: nextOp() })).rejects.toMatchObject({
      key: 'progress:season.already_premium',
    });
    const premium = await claimSeasonRewards({ userId: user.id, operationId: nextOp() });
    expect(premium.tiers).toBe(free.tiers); // premium track catches up on the same tiers
    expect(await getStat(null, user.id, 'season_tiers')).toBe(free.tiers + premium.tiers);
    await expectAudit();
  });

  it('season rollover pays the leaderboard and opens the next season', async () => {
    const [a, b] = [await player(), await player()];
    await seasonStatus(a.id);
    await addXp(null, a.id, 5_000, { source: 'test' });
    await addXp(null, b.id, 1_000, { source: 'test' });
    expect(await rolloverSeason()).toBeNull(); // not over yet
    await getDb()
      .update(seasons)
      .set({ endsAt: new Date(Date.now() - 1_000) })
      .where(eq(seasons.number, 1));
    const before = await walletOf(a.id);
    const result = await rolloverSeason();
    expect(result.closed.number).toBe(1);
    expect(result.opened.number).toBe(2);
    expect(result.winners[0].userId).toBe(a.id);
    expect(await walletOf(a.id)).toBeGreaterThan(before);
    expect((await getUser(a.id)).profile.titles).toContain('season_champion');
    const [old] = await getDb().select().from(seasons).where(eq(seasons.number, 1));
    expect(old.status).toBe('ended');
    // XP now counts for season 2
    await addXp(null, b.id, 500, { source: 'test' });
    const rows = await getDb()
      .select()
      .from(seasonProgress)
      .where(eq(seasonProgress.seasonId, result.opened.id));
    expect(rows.map((row) => row.userId)).toContain(b.id);
    await expectAudit();
  });

  it('reminders are opt-in, delivered once and skipped when no longer due', async () => {
    const user = await player();
    expect(await scheduleReminder(null, user.id, 'daily', new Date(Date.now() - 1_000))).toBeNull();
    await mergeUserJson(null, user.id, 'settings', { reminders: true });
    const scheduled = await scheduleReminder(null, user.id, 'daily', new Date(Date.now() - 1_000));
    expect(scheduled.kind).toBe('daily');
    // rescheduling replaces the pending reminder instead of adding one
    await scheduleReminder(null, user.id, 'daily', new Date(Date.now() - 500));
    expect(await getDb().select().from(reminders).where(eq(reminders.userId, user.id))).toHaveLength(1);
    const result = await sendDueReminders();
    expect(result.due).toBe(1);
    expect((await sendDueReminders()).due).toBe(0);
    // claimed in the meantime → silently skipped
    await updateUser(null, user.id, { lastDailyAt: new Date() });
    await scheduleReminder(null, user.id, 'daily', new Date(Date.now() - 1_000));
    expect((await sendDueReminders()).sent).toBe(0);
  });

  it('leaderboards hide private and banned players, support server scope and ranks', async () => {
    const users = [];
    for (const amount of [5_000n, 9_000n, 7_000n, 3_000n]) {
      const user = await player({ cash: amount });
      await updateUser(null, user.id, { netWorth: amount });
      users.push(user);
    }
    const [low, top, second, hidden] = users;
    await mergeUserJson(null, hidden.id, 'settings', { hideLeaderboard: true });
    await updateUser(null, hidden.id, { netWorth: 50_000n });
    const banned = await player({ cash: 100n });
    await updateUser(null, banned.id, { netWorth: 80_000n });
    await getDb().insert(bans).values({ userId: banned.id, reason: 'test' });

    const board = await computeBoard('networth');
    expect(board.map((entry) => entry.userId)).toEqual([top.id, second.id, low.id]);
    expect((await rankOf('networth', low.id)).rank).toBe(3);
    expect(await rankOf('networth', hidden.id)).toBeNull();
    const wallets = await computeBoard('wallet');
    expect(wallets[0].userId).toBe(top.id);

    trackGuildUser('guild-a', low.id);
    trackGuildUser('guild-a', second.id);
    await flushGuildUsers();
    const server = await leaderboardPage('networth', { scope: 'server', guildId: 'guild-a' });
    expect(server.entries.map((entry) => entry.userId)).toEqual([second.id, low.id]);
    expect((await rankOf('networth', low.id, { guildId: 'guild-a' })).rank).toBe(2);

    await seasonStatus(low.id); // opens season 1
    await addXp(null, low.id, 10_000, { source: 'test' });
    expect(await refreshLeaderboards()).toBeGreaterThan(5);
    const levels = await leaderboardPage('level');
    expect(levels.entries[0].userId).toBe(low.id);
    const season = await leaderboardPage('season');
    expect(season.entries[0].userId).toBe(low.id);
    for (const name of ['weekly', 'streak', 'achievements', 'casino', 'portfolio']) {
      expect(Array.isArray((await leaderboardPage(name)).entries)).toBe(true);
    }
  });
});
