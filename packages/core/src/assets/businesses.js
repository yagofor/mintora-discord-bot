import { userBusinesses, users } from '@mintora/db';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import {
  BUSINESS_MAP,
  BUSINESSES,
  levelMultiplier,
  MAX_BUSINESS_LEVEL,
  UPKEEP,
  upgradeCost,
} from '../content/businesses.js';
import { businessSlotsAt } from '../content/levels.js';
import { getDb } from '../db.js';
import { claimInsurance } from '../economy/insurance.js';
import { AppError } from '../errors.js';
import { payIncome } from '../income/index.js';
import { countItem, removeItem } from '../items/index.js';
import { claimOperation, post, sys, wallet } from '../ledger/index.js';
import { monetarySnapshot, price, recordActivity, reward } from '../monetary/index.js';
import { businessPopulationFactor, PHASE_MULTIPLIERS } from '../monetary/model.js';
import { incStat } from '../progression/stats.js';
import { setting } from '../settings/index.js';
import { lockUser } from '../users/index.js';
import { mulRate } from '../util/money.js';
import { random } from '../util/random.js';

/**
 * Idle businesses. Revenue accrues every hour up to a storage cap (so owners
 * come back), follows the business cycle, pays upkeep and gets a boost when
 * the owner stocks the input good players produce. Collections are taxable
 * income; now and then an incident eats part of the takings unless the
 * business is insured.
 */
const HOUR = 3_600_000;
const AUTO_COLLECT_ACTIVE_MS = 48 * HOUR;
export const INCIDENT_CHANCE = 0.03;
export const INCIDENT_LOSS = 0.3;

export async function businessSlots(executor, user) {
  const licenses = await countItem(executor, user.id, 'business_license');
  return businessSlotsAt((user.prestige ?? 0) > 0 ? Math.max(user.level, 15) : user.level) + licenses;
}

/** Revenue waiting in a business (before inputs, incidents and tax). */
export function pendingRevenue(row, now = new Date()) {
  const business = BUSINESS_MAP.get(row.businessKey);
  if (!business) return { hours: 0, gross: 0n, full: false };
  const hours = Math.min(business.capHours, Math.max(0, (now - row.lastCollectedAt) / HOUR));
  const state = monetarySnapshot();
  const phase = PHASE_MULTIPLIERS[state.phase] ?? 1;
  const monetaryCfg = setting('monetary');
  const population =
    monetaryCfg.moneyDefinition === 'players'
      ? businessPopulationFactor(Number(state.activeEma), monetaryCfg)
      : 1;
  const value = business.revenue * hours * levelMultiplier(row.level) * phase * population * (1 - UPKEEP);
  // reward() never returns 0, so fractions of a coin are not worth collecting yet
  return { hours, gross: value >= 1 ? reward(value) : 0n, full: hours >= business.capHours, business };
}

export async function ownedBusinesses(executor, userId) {
  const db = executor ?? getDb();
  const rows = await db
    .select()
    .from(userBusinesses)
    .where(eq(userBusinesses.userId, String(userId)))
    .orderBy(asc(userBusinesses.id));
  return rows.map((row) => ({
    ...row,
    business: BUSINESS_MAP.get(row.businessKey),
    pending: pendingRevenue(row),
  }));
}

export const businessPrice = (business) => price(business.cost);

export async function buyBusiness({ userId, key, operationId, db = getDb() }) {
  const business = BUSINESS_MAP.get(key);
  if (!business) throw new AppError('assets:business.errors.unknown');
  return db.transaction(async (tx) => {
    await claimOperation(tx, operationId, 'business_buy', userId);
    const user = await lockUser(tx, userId);
    if (user.level < business.level && !(user.prestige > 0))
      throw new AppError('common:level_locked', { level: business.level, current: user.level });
    const owned = await tx.select().from(userBusinesses).where(eq(userBusinesses.userId, user.id));
    if (owned.some((row) => row.businessKey === key)) throw new AppError('assets:business.errors.duplicate');
    const slots = await businessSlots(tx, user);
    if (owned.length >= slots) throw new AppError('assets:business.errors.slots', { slots });
    const cost = businessPrice(business);
    const burned = mulRate(cost, setting('taxes').burnShare);
    await post(
      tx,
      [
        {
          from: wallet(user.id),
          to: sys('treasury'),
          amount: cost,
          type: 'business_purchase',
          meta: { business: key },
        },
        { from: sys('treasury'), to: null, amount: burned, type: 'burn_business', meta: { business: key } },
      ].filter((leg) => leg.amount > 0n),
      { userId: user.id },
    );
    const [row] = await tx.insert(userBusinesses).values({ userId: user.id, businessKey: key }).returning();
    await incStat(tx, user.id, 'businesses_bought', 1);
    await recordActivity(tx, { sector: business.sector, spend: cost });
    return { business, row, cost };
  });
}

async function collectRows(tx, user, rows, now) {
  let gross = 0n;
  let lost = 0n;
  const inputsUsed = [];
  for (const row of rows) {
    const pending = pendingRevenue(row, now);
    if (pending.gross <= 0n) continue;
    let amount = pending.gross;
    const input = pending.business.input;
    if (input) {
      const wanted = Math.floor(input.perHour * pending.hours);
      const have = wanted > 0 ? await countItem(tx, user.id, input.item) : 0;
      const used = Math.min(wanted, have);
      if (used > 0) {
        await removeItem(tx, user.id, input.item, used);
        amount += mulRate(amount, input.boost * (used / wanted));
        inputsUsed.push({ item: input.item, qty: used });
      }
    }
    if (random() < INCIDENT_CHANCE) {
      const loss = mulRate(amount, INCIDENT_LOSS);
      amount -= loss;
      lost += loss;
    }
    gross += amount;
    await tx
      .update(userBusinesses)
      .set({ lastCollectedAt: now, totalEarned: sql`${userBusinesses.totalEarned} + ${amount}` })
      .where(eq(userBusinesses.id, row.id));
    await recordActivity(tx, { sector: pending.business.sector, output: Number(amount) / 1000 });
  }
  return { gross, lost, inputsUsed };
}

/** Collects every business of a user. */
export async function collectBusinesses({ userId, operationId, db = getDb(), now = new Date() }) {
  return db.transaction(async (tx) => {
    await claimOperation(tx, operationId, 'business_collect', userId);
    const user = await lockUser(tx, userId);
    const rows = await tx
      .select()
      .from(userBusinesses)
      .where(eq(userBusinesses.userId, user.id))
      .for('update');
    const { gross, lost, inputsUsed } = await collectRows(tx, user, rows, now);
    if (gross <= 0n) throw new AppError('assets:business.errors.nothing');
    const paid = await payIncome(tx, {
      user,
      gross,
      type: 'business_income',
      meta: { businesses: rows.length },
    });
    const insured =
      lost > 0n ? await claimInsurance(tx, { userId: user.id, type: 'business', loss: lost }) : 0n;
    await incStat(tx, user.id, 'business_income', Number(paid.net));
    return { ...paid, lost, insured, inputsUsed };
  });
}

export async function upgradeBusiness({ userId, businessId, operationId, db = getDb() }) {
  return db.transaction(async (tx) => {
    await claimOperation(tx, operationId, 'business_upgrade', userId);
    const user = await lockUser(tx, userId);
    const [row] = await tx
      .select()
      .from(userBusinesses)
      .where(and(eq(userBusinesses.id, Number(businessId)), eq(userBusinesses.userId, user.id)))
      .for('update');
    if (!row) throw new AppError('assets:business.errors.not_owned');
    if (row.level >= MAX_BUSINESS_LEVEL)
      throw new AppError('assets:business.errors.max_level', { max: MAX_BUSINESS_LEVEL });
    const business = BUSINESS_MAP.get(row.businessKey);
    const cost = price(upgradeCost(business, row.level));
    const burned = mulRate(cost, setting('taxes').burnShare);
    await post(
      tx,
      [
        {
          from: wallet(user.id),
          to: sys('treasury'),
          amount: cost,
          type: 'business_upgrade',
          meta: { business: row.businessKey, level: row.level + 1 },
        },
        {
          from: sys('treasury'),
          to: null,
          amount: burned,
          type: 'burn_business',
          meta: { business: row.businessKey },
        },
      ].filter((leg) => leg.amount > 0n),
      { userId: user.id },
    );
    // settle what accrued at the old level first (upgrading must not inflate past takings)
    const settled = await collectRows(tx, user, [row], new Date());
    const paid =
      settled.gross > 0n
        ? await payIncome(tx, {
            user,
            gross: settled.gross,
            type: 'business_income',
            meta: { settledOnUpgrade: true },
          })
        : null;
    const [updated] = await tx
      .update(userBusinesses)
      .set({ level: row.level + 1 })
      .where(eq(userBusinesses.id, row.id))
      .returning();
    return { business, row: updated, cost, settled: paid?.net ?? 0n };
  });
}

/** Use handler: the auto manager collects businesses every hour for 7 days. */
async function hireManager({ tx, user, item, qty }) {
  const current = user.flags?.autoManagerUntil ? new Date(user.flags.autoManagerUntil).getTime() : 0;
  const until = new Date(
    Math.max(Date.now(), current) + (item.data?.autoCollectDays ?? 7) * qty * 86_400_000,
  ).toISOString();
  await tx
    .update(users)
    .set({ flags: sql`${users.flags} || ${JSON.stringify({ autoManagerUntil: until })}::jsonb` })
    .where(eq(users.id, user.id));
  return { kind: 'manager', message: 'assets:business.manager_hired', vars: { until }, consumed: qty };
}

export function installBusinessHandlers(register) {
  register('auto_manager', hireManager);
}

/** Worker (hourly): collects for players with an active auto manager who played recently. */
export async function autoCollectBusinesses({ db = getDb(), now = new Date(), limit = 500 } = {}) {
  const activeSince = new Date(now.getTime() - AUTO_COLLECT_ACTIVE_MS);
  const managed = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        sql`(${users.flags}->>'autoManagerUntil')::timestamptz > ${now}`,
        gt(users.lastActiveAt, activeSince),
      ),
    )
    .limit(limit);
  let collected = 0;
  for (const { id } of managed) {
    try {
      await collectBusinesses({
        userId: id,
        operationId: `auto-business:${id}:${now.toISOString().slice(0, 13)}`,
        db,
        now,
      });
      collected++;
    } catch {
      // nothing pending or treasury too low — try again next hour
    }
  }
  return { managed: managed.length, collected };
}

export { BUSINESSES, MAX_BUSINESS_LEVEL, upgradeCost };
