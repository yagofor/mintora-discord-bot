import { lotteries, lotteryTickets, users } from '@mintora/db';
import { and, desc, eq, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { AppError, ValidationError } from '../errors.js';
import { claimOperation, getBalance, post, sys, wallet } from '../ledger/index.js';
import { price } from '../monetary/index.js';
import { createNews } from '../news/index.js';
import { notify } from '../ports/notifier.js';
import { incStat } from '../progression/stats.js';
import { setting } from '../settings/index.js';
import { isBankrupt, lockUser, userLocale } from '../users/index.js';
import { mulRate } from '../util/money.js';
import { randInt } from '../util/random.js';
import { HOUR, nextWeekStart, WEEK, zonedParts, zonedTimeToUtc } from '../util/time.js';
import { assertCasinoUnlocked, excludedUntil } from './limits.js';

/**
 * Weekly lottery (draw: Sunday 20:00 local time). Ticket money is split: 70%
 * into the pot, 20% to the treasury and 10% destroyed. One winner takes the
 * whole pot; without tickets the pot rolls over. New rounds are topped up to
 * a minimum pot from the events budget, so there is always something to win.
 */

/** Next Sunday 20:00 (local) that is at least an hour away. */
export function nextDrawAt(now = new Date()) {
  const sundayNoon = new Date(nextWeekStart(now).getTime() - 12 * HOUR);
  const at = (date) => {
    const parts = zonedParts(date);
    return zonedTimeToUtc(parts.year, parts.month, parts.day, 20, 0);
  };
  const draw = at(sundayNoon);
  return draw.getTime() - now.getTime() >= HOUR ? draw : at(new Date(sundayNoon.getTime() + WEEK));
}

/** Tops the pot up to the minimum from the events budget (if it can afford it). */
async function seedPot(tx) {
  const minimum = price(setting('lottery').minPot ?? 0);
  const pot = await getBalance(tx, sys('lottery'));
  if (minimum <= pot) return 0n;
  const missing = minimum - pot;
  const budget = await getBalance(tx, sys('events'));
  const amount = budget > missing * 4n ? missing : 0n;
  if (amount > 0n)
    await post(tx, [{ from: sys('events'), to: sys('lottery'), amount, type: 'lottery_seed' }]);
  return amount;
}

/** Returns the open lottery, opening a new round if there is none. */
export async function ensureOpenLottery(tx) {
  const [open] = await tx
    .select()
    .from(lotteries)
    .where(eq(lotteries.status, 'open'))
    .orderBy(desc(lotteries.id))
    .limit(1)
    .for('update');
  if (open) return open;
  const [created] = await tx
    .insert(lotteries)
    .values({ drawAt: nextDrawAt(), ticketPrice: ticketPrice() })
    .returning();
  await seedPot(tx);
  return created;
}

export async function currentLottery(executor) {
  const db = executor ?? getDb();
  const [row] = await db
    .select()
    .from(lotteries)
    .where(eq(lotteries.status, 'open'))
    .orderBy(desc(lotteries.id))
    .limit(1);
  return row ?? null;
}

/** Everything `/lottery` shows. Opens the first round on demand. */
export async function lotteryOverview(userId) {
  return getDb().transaction(async (tx) => {
    const lottery = await ensureOpenLottery(tx);
    // one transaction = one connection: queries run sequentially
    const pot = await getBalance(tx, sys('lottery'));
    const mine = userId ? await ticketsOf(tx, lottery.id, userId) : 0;
    const last = await lastDraws(tx, 3);
    const chance = lottery.totalTickets > 0 ? mine / lottery.totalTickets : 0;
    return { lottery, pot, mine, chance, last, maxTickets: setting('lottery').maxTickets };
  });
}

export async function ticketsOf(executor, lotteryId, userId) {
  const db = executor ?? getDb();
  const [row] = await db
    .select()
    .from(lotteryTickets)
    .where(and(eq(lotteryTickets.lotteryId, lotteryId), eq(lotteryTickets.userId, String(userId))));
  return row?.tickets ?? 0;
}

export const ticketPrice = () => price(setting('lottery').ticketPrice);

export async function buyTickets({ userId, count, operationId }) {
  if (!Number.isInteger(count) || count <= 0) throw new ValidationError('errors:invalid_amount');
  const cfg = setting('lottery');
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'lottery', userId);
    const user = await lockUser(tx, userId);
    assertCasinoUnlocked(user, 'lottery');
    if (isBankrupt(user)) throw new AppError('errors:bankrupt', { until: user.bankruptUntil });
    const excluded = excludedUntil(user.settings?.casino);
    if (excluded) throw new AppError('casino:errors.excluded', { until: excluded });
    const lottery = await ensureOpenLottery(tx);
    if (lottery.drawAt <= new Date()) throw new AppError('casino:lottery.closed');
    const owned = await ticketsOf(tx, lottery.id, user.id);
    if (owned + count > cfg.maxTickets)
      throw new AppError('casino:lottery.max', { max: cfg.maxTickets, owned });
    const total = lottery.ticketPrice * BigInt(count);
    const toTreasury = mulRate(total, cfg.treasuryShare);
    const burned = mulRate(total, cfg.burnShare);
    const toPot = total - toTreasury - burned;
    await post(
      tx,
      [
        {
          from: wallet(user.id),
          to: sys('lottery'),
          amount: toPot,
          type: 'lottery_ticket',
          meta: { lottery: lottery.id, count },
        },
        { from: wallet(user.id), to: sys('treasury'), amount: toTreasury, type: 'lottery_tax' },
        { from: wallet(user.id), to: null, amount: burned, type: 'lottery_burn' },
      ],
      { userId: user.id },
    );
    await tx
      .insert(lotteryTickets)
      .values({ lotteryId: lottery.id, userId: user.id, tickets: count })
      .onConflictDoUpdate({
        target: [lotteryTickets.lotteryId, lotteryTickets.userId],
        set: { tickets: sql`${lotteryTickets.tickets} + ${count}` },
      });
    await tx
      .update(lotteries)
      .set({ totalTickets: sql`${lotteries.totalTickets} + ${count}` })
      .where(eq(lotteries.id, lottery.id));
    await incStat(tx, user.id, 'lottery_tickets', count);
    return {
      lottery: { ...lottery, totalTickets: lottery.totalTickets + count },
      count,
      total,
      owned: owned + count,
      pot: await getBalance(tx, sys('lottery')),
    };
  });
}

/** Worker (weekly): draws the winner and opens the next lottery. */
export async function drawLottery({ db = getDb(), force = false } = {}) {
  const result = await db.transaction(async (tx) => {
    const [lottery] = await tx
      .select()
      .from(lotteries)
      .where(eq(lotteries.status, 'open'))
      .orderBy(desc(lotteries.id))
      .limit(1)
      .for('update');
    if (!lottery) {
      await ensureOpenLottery(tx);
      return null;
    }
    if (!force && lottery.drawAt > new Date()) return null;
    const pot = await getBalance(tx, sys('lottery'));
    let winner = null;
    let winningTicket = null;
    let winnerTickets = 0;
    if (lottery.totalTickets > 0 && pot > 0n) {
      winningTicket = randInt(0, lottery.totalTickets - 1);
      const holders = await tx
        .select()
        .from(lotteryTickets)
        .where(eq(lotteryTickets.lotteryId, lottery.id))
        .orderBy(lotteryTickets.userId);
      let cursor = 0;
      for (const holder of holders) {
        cursor += holder.tickets;
        if (winningTicket < cursor) {
          winner = holder.userId;
          winnerTickets = holder.tickets;
          break;
        }
      }
      if (winner) {
        await post(
          tx,
          [
            {
              from: sys('lottery'),
              to: wallet(winner),
              amount: pot,
              type: 'lottery_win',
              meta: { lottery: lottery.id },
            },
          ],
          { userId: winner },
        );
        await incStat(tx, winner, 'lottery_wins', 1);
      }
    }
    await tx
      .update(lotteries)
      .set({
        status: 'drawn',
        winnerId: winner,
        winningTicket,
        prize: winner ? pot : 0n,
        drawnAt: new Date(),
      })
      .where(eq(lotteries.id, lottery.id));
    const [next] = await tx
      .insert(lotteries)
      .values({ drawAt: nextDrawAt(), ticketPrice: ticketPrice() })
      .returning();
    const seeded = await seedPot(tx);
    return {
      lottery,
      winner,
      winningTicket,
      winnerTickets,
      pot: winner ? pot : 0n,
      rolledOver: winner ? 0n : pot,
      seeded,
      next,
    };
  });
  if (result?.winner) {
    const [user] = await db.select().from(users).where(eq(users.id, result.winner));
    await notify('lottery_win', {
      userId: result.winner,
      locale: userLocale(user),
      amount: result.pot,
      tickets: result.winnerTickets,
      totalTickets: result.lottery.totalTickets,
    });
    await createNews(db, {
      kind: 'lottery',
      headlineKey: 'news:lottery',
      params: { amount: result.pot },
      data: {
        round: result.lottery.id,
        tickets: result.lottery.totalTickets,
        winnerTickets: result.winnerTickets,
        user: result.winner,
      },
      importance: 2,
      ttlHours: 48,
    });
  }
  return result;
}

export async function lastDraws(executor, limit = 5) {
  const db = executor ?? getDb();
  return db
    .select()
    .from(lotteries)
    .where(eq(lotteries.status, 'drawn'))
    .orderBy(desc(lotteries.id))
    .limit(limit);
}
