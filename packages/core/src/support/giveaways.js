import { giveawayEntries, giveaways, guildConfigs, transactions, users, worldState } from '@mintora/db';
import { and, count, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { AppError } from '../errors.js';
import { affordable } from '../income/index.js';
import { addItem } from '../items/index.js';
import { post, resolveAccountId, sys, wallet } from '../ledger/index.js';
import { reward } from '../monetary/index.js';
import { notify } from '../ports/notifier.js';
import { incStat } from '../progression/stats.js';
import { setting } from '../settings/index.js';
import { accountAgeDays, userLocale } from '../users/index.js';
import { random } from '../util/random.js';
import { dayKey, weekKey, zonedParts } from '../util/time.js';

/**
 * Giveaways (support server). Prizes are paid from the events budget, so
 * they never create money; the weekly budget caps automatic giveaways.
 * Winners are drawn with cryptographic randomness, boosters get a double
 * entry.
 */
export const MILESTONES = Object.freeze([100, 250, 500, 1_000, 2_500, 5_000, 10_000, 25_000]);
const PRIZE_TYPES = ['giveaway_prize', 'event_reward'];

export async function createGiveaway({
  guildId,
  channelId,
  title,
  prize,
  winners = 1,
  durationMs,
  requirements = {},
  auto = false,
  hostId = null,
  db = getDb(),
}) {
  if (!prize?.coins && !prize?.item) throw new AppError('support:giveaways.errors.no_prize');
  const [row] = await db
    .insert(giveaways)
    .values({
      guildId,
      channelId,
      title: String(title).slice(0, 120),
      prize,
      winnersCount: Math.max(1, Math.min(20, Math.round(winners))),
      requirements,
      endsAt: new Date(Date.now() + durationMs),
      auto,
      hostId,
    })
    .returning();
  return row;
}

export async function setGiveawayMessage(giveawayId, messageId, { db = getDb() } = {}) {
  await db
    .update(giveaways)
    .set({ messageId })
    .where(eq(giveaways.id, Number(giveawayId)));
}

export async function getGiveaway(giveawayId, { db = getDb() } = {}) {
  const [row] = await db
    .select()
    .from(giveaways)
    .where(eq(giveaways.id, Number(giveawayId)));
  return row ?? null;
}

/** Joins (or, on a second press, leaves) a running giveaway. */
export async function toggleEntry({ giveawayId, userId, booster = false, db = getDb() }) {
  return db.transaction(async (tx) => {
    const [giveaway] = await tx
      .select()
      .from(giveaways)
      .where(eq(giveaways.id, Number(giveawayId)))
      .for('update');
    if (!giveaway || giveaway.status !== 'running' || giveaway.endsAt <= new Date())
      throw new AppError('support:giveaways.errors.over');
    const [user] = await tx
      .select()
      .from(users)
      .where(eq(users.id, String(userId)));
    if (!user) throw new AppError('errors:user_not_found');
    const { minLevel = 1, minAccountDays = 0 } = giveaway.requirements ?? {};
    if (user.level < minLevel && !(user.prestige > 0))
      throw new AppError('support:giveaways.errors.level', { level: minLevel });
    if (accountAgeDays(user) < minAccountDays)
      throw new AppError('support:giveaways.errors.account', { days: minAccountDays });
    const [existing] = await tx
      .select()
      .from(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, giveaway.id), eq(giveawayEntries.userId, user.id)));
    if (existing)
      await tx
        .delete(giveawayEntries)
        .where(and(eq(giveawayEntries.giveawayId, giveaway.id), eq(giveawayEntries.userId, user.id)));
    else
      await tx
        .insert(giveawayEntries)
        .values({ giveawayId: giveaway.id, userId: user.id, weight: booster ? 2 : 1 });
    const [{ total }] = await tx
      .select({ total: count() })
      .from(giveawayEntries)
      .where(eq(giveawayEntries.giveawayId, giveaway.id));
    const [updated] = await tx
      .update(giveaways)
      .set({ entriesCount: Number(total) })
      .where(eq(giveaways.id, giveaway.id))
      .returning();
    return { giveaway: updated, entered: !existing };
  });
}

/** Weighted draw without replacement (pure). */
export function drawWinners(entries, count, rng = random) {
  const pool = entries.map((entry) => ({ ...entry, weight: Math.max(1, entry.weight ?? 1) }));
  const winners = [];
  while (winners.length < count && pool.length) {
    const total = pool.reduce((sum, entry) => sum + entry.weight, 0);
    let roll = rng() * total;
    let index = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      roll -= pool[i].weight;
      if (roll < 0) {
        index = i;
        break;
      }
    }
    winners.push(pool.splice(index, 1)[0].userId);
  }
  return winners;
}

async function payPrize(tx, giveaway, userId) {
  const prize = giveaway.prize ?? {};
  const paid = { userId, coins: '0', item: null };
  if (prize.coins) {
    const amount = await affordable(tx, reward(prize.coins), { source: sys('events'), allowZero: true });
    if (amount > 0n) {
      await post(
        tx,
        [
          {
            from: sys('events'),
            to: wallet(userId),
            amount,
            type: 'giveaway_prize',
            meta: { giveaway: giveaway.id },
          },
        ],
        { userId },
      );
      paid.coins = amount.toString();
    }
  }
  if (prize.item) {
    await addItem(tx, userId, prize.item, prize.qty ?? 1);
    paid.item = prize.item;
  }
  await incStat(tx, userId, 'giveaways_won', 1);
  return paid;
}

async function notifyWinners(db, giveaway, paid) {
  for (const entry of paid) {
    const [user] = await db.select().from(users).where(eq(users.id, entry.userId));
    await notify('giveaway_won', {
      userId: entry.userId,
      locale: userLocale(user),
      title: giveaway.title,
      coins: entry.coins,
      item: entry.item,
      guildId: giveaway.guildId,
      channelId: null,
    });
  }
}

/** Ends a giveaway: draws and pays the winners. */
export async function endGiveaway({ giveawayId, db = getDb() }) {
  const result = await db.transaction(async (tx) => {
    const [giveaway] = await tx
      .select()
      .from(giveaways)
      .where(eq(giveaways.id, Number(giveawayId)))
      .for('update');
    if (!giveaway || giveaway.status !== 'running') throw new AppError('support:giveaways.errors.over');
    const entries = await tx
      .select()
      .from(giveawayEntries)
      .where(eq(giveawayEntries.giveawayId, giveaway.id));
    const winners = drawWinners(entries, giveaway.winnersCount);
    const paid = [];
    for (const userId of winners) paid.push(await payPrize(tx, giveaway, userId));
    const [ended] = await tx
      .update(giveaways)
      .set({ status: 'ended', winners: paid })
      .where(eq(giveaways.id, giveaway.id))
      .returning();
    return { giveaway: ended, winners: paid };
  });
  await notifyWinners(db, result.giveaway, result.winners);
  return result;
}

/** Draws additional winners (previous winners excluded). */
export async function rerollGiveaway({ giveawayId, count: extra = 1, db = getDb() }) {
  const result = await db.transaction(async (tx) => {
    const [giveaway] = await tx
      .select()
      .from(giveaways)
      .where(eq(giveaways.id, Number(giveawayId)))
      .for('update');
    if (!giveaway || giveaway.status !== 'ended') throw new AppError('support:giveaways.errors.not_ended');
    const previous = new Set((giveaway.winners ?? []).map((entry) => entry.userId));
    const entries = (
      await tx.select().from(giveawayEntries).where(eq(giveawayEntries.giveawayId, giveaway.id))
    ).filter((entry) => !previous.has(entry.userId));
    const winners = drawWinners(entries, Math.max(1, extra));
    const paid = [];
    for (const userId of winners) paid.push(await payPrize(tx, giveaway, userId));
    const [updated] = await tx
      .update(giveaways)
      .set({ winners: [...(giveaway.winners ?? []), ...paid] })
      .where(eq(giveaways.id, giveaway.id))
      .returning();
    return { giveaway: updated, winners: paid };
  });
  await notifyWinners(db, result.giveaway, result.winners);
  return result;
}

export async function dueGiveaways({ db = getDb(), now = new Date() } = {}) {
  return db
    .select()
    .from(giveaways)
    .where(and(eq(giveaways.status, 'running'), lte(giveaways.endsAt, now)));
}

/* ───────────────────────────── automatic giveaways ───────────────────────────── */

/** Coins paid from the events budget this week (giveaways + live events). */
export async function spentThisWeek({ db = getDb(), now = new Date() } = {}) {
  const parts = zonedParts(now);
  const weekday = (new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay() + 6) % 7;
  const since = new Date(now.getTime() - weekday * 86_400_000 - (parts.hour * 60 + parts.minute) * 60_000);
  const eventsAccount = await resolveAccountId(db, sys('events'));
  const [row] = await db
    .select({ total: sql`COALESCE(SUM(${transactions.amount}), 0)` })
    .from(transactions)
    .where(
      and(
        eq(transactions.fromAccountId, eventsAccount),
        inArray(transactions.type, PRIZE_TYPES),
        gte(transactions.createdAt, since),
      ),
    );
  return BigInt(row?.total ?? 0);
}

async function marker(db, key) {
  const [row] = await db.select().from(worldState).where(eq(worldState.key, key));
  return row?.value ?? null;
}

async function setMarker(db, key, value = true) {
  await db
    .insert(worldState)
    .values({ key, value })
    .onConflictDoUpdate({ target: worldState.key, set: { value, updatedAt: new Date() } });
}

/**
 * Decides which automatic giveaways should start now. Returns plain specs;
 * the worker creates and posts them.
 */
export async function plannedGiveaways({ db = getDb(), now = new Date(), rng = random } = {}) {
  const cfg = setting('support');
  if (!cfg.autoGiveaways) return [];
  const budget = BigInt(cfg.eventBudgetWeekly ?? 0);
  if (budget > 0n && (await spentThisWeek({ db, now })) >= budget) return [];
  const specs = [];
  const { hour } = zonedParts(now);
  const [start, end] = cfg.activeHours ?? [11, 24];
  const active = hour >= start && hour < end;
  const today = `giveaway:daily:${dayKey(now)}`;
  if (cfg.dailyGiveaway?.enabled && active && !(await marker(db, today))) {
    // spread the start over the active hours: the later it gets, the likelier it starts
    const progress = (hour - start + 1) / Math.max(1, end - start);
    if (rng() < Math.max(0.08, progress / 3) || hour >= end - 2) {
      specs.push({
        kind: 'daily',
        marker: today,
        prize: { coins: cfg.dailyGiveaway.prize },
        winners: cfg.dailyGiveaway.winners,
        hours: cfg.dailyGiveaway.hours,
      });
    }
  }
  const week = `giveaway:weekly:${weekKey(now)}`;
  const weekday =
    (new Date(Date.UTC(zonedParts(now).year, zonedParts(now).month - 1, zonedParts(now).day)).getUTCDay() +
      6) %
    7;
  if (cfg.weeklyGiveaway?.enabled && weekday >= 4 && hour >= 18 && !(await marker(db, week))) {
    specs.push({
      kind: 'weekly',
      marker: week,
      prize: { coins: cfg.weeklyGiveaway.prize },
      winners: cfg.weeklyGiveaway.winners,
      hours: cfg.weeklyGiveaway.hours,
    });
  }
  const [{ servers }] = await db
    .select({ servers: count() })
    .from(guildConfigs)
    .where(eq(guildConfigs.active, true));
  for (const milestone of MILESTONES) {
    const key = `giveaway:milestone:${milestone}`;
    if (Number(servers) >= milestone && !(await marker(db, key))) {
      specs.push({
        kind: 'milestone',
        marker: key,
        milestone,
        prize: { coins: Math.round(cfg.weeklyGiveaway.prize * (1 + MILESTONES.indexOf(milestone) / 2)) },
        winners: 10,
        hours: 72,
      });
      break;
    }
  }
  return specs;
}

export async function markPlanned(spec, { db = getDb() } = {}) {
  await setMarker(db, spec.marker, { at: new Date().toISOString() });
}
