import { seasonProgress, seasons, users } from '@mintora/db';
import { and, count, desc, eq, gt, gte, sql } from 'drizzle-orm';
import {
  prizeFor,
  prizeScale,
  SEASON_DAYS,
  SEASON_PRIZE_MIN_XP,
  SEASON_THEMES,
  SEASON_TIERS,
  SEASON_XP_PER_TIER,
  tierForXp,
  tierRewards,
} from '../content/season.js';
import { advisoryXactLock, getDb } from '../db.js';
import { AppError } from '../errors.js';
import { affordable } from '../income/index.js';
import { addItem } from '../items/index.js';
import { claimOperation, post, sys, wallet } from '../ledger/index.js';
import { price, reward } from '../monetary/index.js';
import { createNews } from '../news/index.js';
import { notify } from '../ports/notifier.js';
import { setting } from '../settings/index.js';
import { lockUser, userLocale } from '../users/index.js';
import { grantBadge, grantTitle } from './cosmetics.js';
import { incStat } from './stats.js';

/**
 * 30-day seasons. Season XP mirrors every XP gain (plus quest bonuses); tiers
 * unlock free and premium rewards, and the top players win prizes when the
 * season closes.
 */

let cached = { season: null, at: 0 };
const CACHE_MS = 60_000;

export function __resetSeasonCache() {
  cached = { season: null, at: 0 };
}

async function activeSeason(db) {
  const [row] = await db
    .select()
    .from(seasons)
    .where(eq(seasons.status, 'active'))
    .orderBy(desc(seasons.id))
    .limit(1);
  return row ?? null;
}

/** Active season (cached); `null` while none is running. */
export async function currentSeason(executor, { fresh = false } = {}) {
  const now = Date.now();
  if (!fresh && cached.season && now - cached.at < CACHE_MS && cached.season.endsAt.getTime() > now)
    return cached.season;
  const row = await activeSeason(executor ?? getDb());
  cached = { season: row, at: now };
  return row;
}

/** Makes sure a season is running (first boot / after a rollover). */
export async function ensureSeason(tx, now = new Date()) {
  await advisoryXactLock(tx, 'season');
  const active = await activeSeason(tx);
  if (active) return active;
  const [last] = await tx.select().from(seasons).orderBy(desc(seasons.number)).limit(1);
  const number = (last?.number ?? 0) + 1;
  const [created] = await tx
    .insert(seasons)
    .values({
      number,
      theme: number === 1 ? 'genesis' : SEASON_THEMES[(number - 2) % SEASON_THEMES.length],
      startsAt: now,
      endsAt: new Date(now.getTime() + SEASON_DAYS * 86_400_000),
      status: 'active',
    })
    .returning();
  cached = { season: created, at: Date.now() };
  return created;
}

/** Credits season XP (called from `addXp` and quest rewards). */
export async function addSeasonXp(tx, userId, amount) {
  if (!amount || amount <= 0) return;
  const season = await currentSeason(tx);
  if (!season || season.endsAt <= new Date()) return;
  await tx
    .insert(seasonProgress)
    .values({ seasonId: season.id, userId: String(userId), xp: Math.round(amount) })
    .onConflictDoUpdate({
      target: [seasonProgress.seasonId, seasonProgress.userId],
      set: { xp: sql`${seasonProgress.xp} + excluded.xp` },
    });
}

async function progressRow(db, seasonId, userId) {
  const [row] = await db
    .select()
    .from(seasonProgress)
    .where(and(eq(seasonProgress.seasonId, seasonId), eq(seasonProgress.userId, String(userId))));
  return (
    row ?? { seasonId, userId: String(userId), xp: 0, premium: false, claimedFree: [], claimedPremium: [] }
  );
}

export const premiumPrice = () => price(setting('season').premiumPrice);

/** Everything `/season` shows. */
export async function seasonStatus(userId, { db = getDb() } = {}) {
  const season = await db.transaction((tx) => ensureSeason(tx));
  const progress = await progressRow(db, season.id, userId);
  const tier = tierForXp(progress.xp);
  const claimedFree = new Set(progress.claimedFree);
  const claimedPremium = new Set(progress.claimedPremium);
  let claimable = 0;
  for (let t = 1; t <= tier; t++) {
    if (!claimedFree.has(t)) claimable++;
    if (progress.premium && !claimedPremium.has(t)) claimable++;
  }
  const [{ ahead }] = await db
    .select({ ahead: count() })
    .from(seasonProgress)
    .where(and(eq(seasonProgress.seasonId, season.id), gt(seasonProgress.xp, progress.xp)));
  return {
    season,
    progress,
    tier,
    xpInTier: tier >= SEASON_TIERS ? SEASON_XP_PER_TIER : progress.xp % SEASON_XP_PER_TIER,
    claimable,
    rank: progress.xp > 0 ? Number(ahead) + 1 : null,
    premiumPrice: premiumPrice(),
  };
}

export async function seasonTop(executor, seasonId, limit = 10) {
  const db = executor ?? getDb();
  return db
    .select({ userId: seasonProgress.userId, xp: seasonProgress.xp })
    .from(seasonProgress)
    .where(eq(seasonProgress.seasonId, seasonId))
    .orderBy(desc(seasonProgress.xp))
    .limit(limit);
}

/** Unlocks the premium track: half of the price is burned, half goes to the treasury. */
export async function buyPremium({ userId, operationId, db = getDb() }) {
  return db.transaction(async (tx) => {
    await claimOperation(tx, operationId, 'season_premium', userId);
    const user = await lockUser(tx, userId);
    const season = await ensureSeason(tx);
    const progress = await progressRow(tx, season.id, user.id);
    if (progress.premium) throw new AppError('progress:season.already_premium');
    const cost = premiumPrice();
    const burned = cost / 2n;
    await post(
      tx,
      [
        {
          from: wallet(user.id),
          to: null,
          amount: burned,
          type: 'season_premium_burn',
          meta: { season: season.number },
        },
        {
          from: wallet(user.id),
          to: sys('treasury'),
          amount: cost - burned,
          type: 'season_premium',
          meta: { season: season.number },
        },
      ],
      { userId: user.id },
    );
    await tx
      .insert(seasonProgress)
      .values({ seasonId: season.id, userId: user.id, premium: true })
      .onConflictDoUpdate({
        target: [seasonProgress.seasonId, seasonProgress.userId],
        set: { premium: true },
      });
    return { cost, season };
  });
}

/** Players who reached the prize threshold this season. */
async function countQualified(tx, seasonId) {
  const [row] = await tx
    .select({ n: sql`COUNT(*)::int` })
    .from(seasonProgress)
    .where(and(eq(seasonProgress.seasonId, seasonId), gte(seasonProgress.xp, SEASON_PRIZE_MIN_XP)));
  return Number(row?.n ?? 0);
}

async function grantReward(tx, userId, value) {
  const granted = { coins: 0n, items: [], titles: [], badges: [] };
  if (value.coins) {
    const coins = await affordable(tx, reward(value.coins), { allowZero: true });
    if (coins > 0n) {
      await post(tx, [{ from: sys('treasury'), to: wallet(userId), amount: coins, type: 'season_reward' }], {
        userId,
      });
      granted.coins = coins;
    }
  }
  if (value.item) {
    await addItem(tx, userId, value.item, value.qty ?? 1);
    granted.items.push(value.item);
  }
  if (value.title && (await grantTitle(tx, userId, value.title))) granted.titles.push(value.title);
  if (value.badge && (await grantBadge(tx, userId, value.badge))) granted.badges.push(value.badge);
  return granted;
}

/** Claims every reached tier on the free track (and premium if unlocked). */
export async function claimSeasonRewards({ userId, operationId, db = getDb() }) {
  return db.transaction(async (tx) => {
    await claimOperation(tx, operationId, 'season_claim', userId);
    const user = await lockUser(tx, userId);
    const season = await ensureSeason(tx);
    const [progress] = await tx
      .select()
      .from(seasonProgress)
      .where(and(eq(seasonProgress.seasonId, season.id), eq(seasonProgress.userId, user.id)))
      .for('update');
    if (!progress) throw new AppError('progress:season.nothing_to_claim');
    const tier = tierForXp(progress.xp);
    const claimedFree = new Set(progress.claimedFree);
    const claimedPremium = new Set(progress.claimedPremium);
    const total = { coins: 0n, items: [], titles: [], badges: [], tiers: 0 };
    const add = (granted) => {
      total.coins += granted.coins;
      total.items.push(...granted.items);
      total.titles.push(...granted.titles);
      total.badges.push(...granted.badges);
      total.tiers++;
    };
    for (let t = 1; t <= tier; t++) {
      const rewards = tierRewards(t);
      if (!claimedFree.has(t)) {
        add(await grantReward(tx, user.id, rewards.free));
        claimedFree.add(t);
      }
      if (progress.premium && !claimedPremium.has(t)) {
        add(await grantReward(tx, user.id, rewards.premium));
        claimedPremium.add(t);
      }
    }
    if (!total.tiers) throw new AppError('progress:season.nothing_to_claim');
    await tx
      .update(seasonProgress)
      .set({
        claimedFree: [...claimedFree].sort((a, b) => a - b),
        claimedPremium: [...claimedPremium].sort((a, b) => a - b),
      })
      .where(and(eq(seasonProgress.seasonId, season.id), eq(seasonProgress.userId, user.id)));
    await incStat(tx, user.id, 'season_tiers', total.tiers);
    return total;
  });
}

/** Worker: closes a finished season, pays the leaderboard prizes and opens the next one. */
export async function rolloverSeason({ db = getDb(), now = new Date() } = {}) {
  const result = await db.transaction(async (tx) => {
    await advisoryXactLock(tx, 'season');
    const [season] = await tx
      .select()
      .from(seasons)
      .where(eq(seasons.status, 'active'))
      .orderBy(desc(seasons.id))
      .limit(1)
      .for('update');
    if (!season) return { opened: await ensureSeason(tx, now), closed: null };
    if (season.endsAt > now) return null;
    const top = await seasonTop(tx, season.id, 25);
    const qualified = top.filter((entry) => Number(entry.xp) >= SEASON_PRIZE_MIN_XP);
    const scale = prizeScale(await countQualified(tx, season.id));
    const winners = [];
    for (const [index, entry] of qualified.entries()) {
      const prize = prizeFor(index + 1);
      if (!prize) continue;
      const granted = await grantReward(tx, entry.userId, {
        ...prize,
        coins: prize.coins ? Math.round(prize.coins * scale) : undefined,
      });
      winners.push({
        rank: index + 1,
        userId: entry.userId,
        xp: entry.xp,
        coins: granted.coins.toString(),
        title: granted.titles[0] ?? null,
      });
    }
    await tx.update(seasons).set({ status: 'ended', results: { winners } }).where(eq(seasons.id, season.id));
    const opened = await ensureSeason(tx, now);
    return { closed: season, winners, opened };
  });
  if (result?.closed) {
    __resetSeasonCache();
    // every prize winner is told by DM — money never appears unexplained
    for (const winner of result.winners) {
      const [user] = await db.select().from(users).where(eq(users.id, winner.userId));
      await notify('season_prize', {
        userId: winner.userId,
        locale: userLocale(user),
        rank: winner.rank,
        amount: winner.coins,
        season: result.closed.number,
      });
    }
    if (result.winners[0]) {
      await createNews(db, {
        kind: 'season',
        headlineKey: 'news:season',
        params: { season: result.closed.number, user: result.winners[0].userId },
        data: {
          season: result.closed.number,
          winners: result.winners
            .slice(0, 3)
            .map((winner) => ({ user: winner.userId, rank: winner.rank, coins: winner.coins })),
        },
        importance: 2,
        ttlHours: 48,
      });
    }
  }
  return result;
}
