import { contractContributions, contracts, users } from '@mintora/db';
import { and, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import { getDb, one } from '../db.js';
import { EFFECTS, startEffect } from '../effects/index.js';
import { AppError, ValidationError } from '../errors.js';
import { payIncome } from '../income/index.js';
import { countItem, getItem, removeItem } from '../items/index.js';
import { claimOperation } from '../ledger/index.js';
import { recordActivity, reward } from '../monetary/index.js';
import { createNews } from '../news/index.js';
import { notify } from '../ports/notifier.js';
import { addXp } from '../progression/levels.js';
import { incStat } from '../progression/stats.js';
import { userLocale } from '../users/index.js';
import { pick, random, shuffle } from '../util/random.js';

/**
 * City contracts: global orders everyone contributes to. The reward pool is
 * shared by contribution; fulfilled contracts unlock a server-wide bonus.
 */
export const TEMPLATES = Object.freeze([
  { item: 'iron_ingot', perUser: 4 },
  { item: 'plank', perUser: 12 },
  { item: 'flour', perUser: 8 },
  { item: 'glass', perUser: 6 },
  { item: 'salmon', perUser: 3 },
  { item: 'bread', perUser: 6 },
  { item: 'copper_wire', perUser: 6 },
  { item: 'steel', perUser: 2 },
  { item: 'furniture', perUser: 1 },
  { item: 'roasted_coffee', perUser: 3 },
  { item: 'coal', perUser: 15 },
  { item: 'wheat', perUser: 20 },
  { item: 'pizza', perUser: 2 },
  { item: 'trout', perUser: 6 },
]);

export const BUFFS = Object.freeze([
  { kind: EFFECTS.WORK_BONUS, multiplier: 1.1 },
  { kind: EFFECTS.DOUBLE_XP, multiplier: 1.5 },
  { kind: EFFECTS.MARKET_BOOM, multiplier: 1.15 },
]);

const DURATION_MS = 6 * 3_600_000;
/** Contributors a fulfilled contract needs before it unlocks its global buff. */
export const MIN_BUFF_CONTRIBUTORS = 3;
const ACTIVE_CONTRACTS = 3;
const PREMIUM = 1.8;

export async function activeContracts(executor) {
  const db = executor ?? getDb();
  return db.select().from(contracts).where(eq(contracts.status, 'active')).orderBy(contracts.id);
}

export async function contractById(executor, id) {
  const db = executor ?? getDb();
  const [row] = await db
    .select()
    .from(contracts)
    .where(eq(contracts.id, Number(id)));
  return row ?? null;
}

export async function topContributors(executor, contractId, limit = 5) {
  const db = executor ?? getDb();
  return db
    .select()
    .from(contractContributions)
    .where(eq(contractContributions.contractId, Number(contractId)))
    .orderBy(desc(contractContributions.qty))
    .limit(limit);
}

/** Creates new contracts sized to the active population. */
export async function createContracts(executor, count = ACTIVE_CONTRACTS) {
  const db = executor ?? getDb();
  const active = await one(
    db,
    sql`SELECT COUNT(*) AS c FROM ${users} WHERE last_active_at > now() - interval '24 hours'`,
  );
  const players = Math.max(10, Number(active?.c ?? 0));
  const existing = new Set((await activeContracts(db)).map((row) => row.itemKey));
  const created = [];
  for (const template of shuffle(TEMPLATES)
    .filter((entry) => !existing.has(entry.item))
    .slice(0, count)) {
    const item = getItem(template.item);
    if (!item) continue;
    const target = Math.max(50, Math.round(template.perUser * players * (0.8 + random() * 0.4)));
    const pool = reward(Number(item.sellValue) * target * PREMIUM);
    const buff = pick(BUFFS);
    const [row] = await db
      .insert(contracts)
      .values({
        itemKey: template.item,
        targetQty: target,
        rewardPool: pool,
        endsAt: new Date(Date.now() + DURATION_MS),
        buff,
      })
      .returning();
    created.push(row);
  }
  return created;
}

/** Pays contributors and closes a contract (fulfilled or expired). */
async function settle(tx, contract, fulfilled) {
  const contributions = await tx
    .select()
    .from(contractContributions)
    .where(eq(contractContributions.contractId, contract.id));
  const delivered = contributions.reduce((sum, entry) => sum + entry.qty, 0);
  const ratio = Math.min(1, delivered / contract.targetQty);
  const pool = fulfilled
    ? contract.rewardPool
    : (contract.rewardPool * BigInt(Math.round(ratio * 600))) / 1000n;
  const payouts = [];
  for (const entry of contributions) {
    if (entry.qty <= 0 || delivered <= 0) continue;
    const amount = (pool * BigInt(entry.qty)) / BigInt(delivered);
    if (amount <= 0n) continue;
    const [user] = await tx.select().from(users).where(eq(users.id, entry.userId));
    if (!user) continue;
    const paid = await payIncome(tx, {
      user,
      gross: amount,
      type: 'contract',
      meta: { contract: contract.id },
    });
    await tx
      .update(contractContributions)
      .set({ paid: paid.net })
      .where(
        and(
          eq(contractContributions.contractId, contract.id),
          eq(contractContributions.userId, entry.userId),
        ),
      );
    await incStat(tx, user.id, 'contract_income', Number(paid.net));
    payouts.push({ user, amount: paid.net, qty: entry.qty });
  }
  await tx
    .update(contracts)
    .set({ status: fulfilled ? 'completed' : 'expired', deliveredQty: delivered })
    .where(eq(contracts.id, contract.id));
  return { payouts, pool, delivered, ratio };
}

/** Delivers items to a contract. */
export async function deliver({ userId, contractId, qty, operationId }) {
  if (!Number.isInteger(qty) || qty <= 0) throw new ValidationError('errors:invalid_amount');
  const outcome = await getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'contract', userId);
    const [contract] = await tx
      .select()
      .from(contracts)
      .where(eq(contracts.id, Number(contractId)))
      .for('update');
    if (!contract || contract.status !== 'active' || contract.endsAt <= new Date())
      throw new AppError('work:contracts.closed');
    const remaining = contract.targetQty - contract.deliveredQty;
    const have = await countItem(tx, userId, contract.itemKey);
    const amount = Math.min(qty, remaining, have);
    if (amount <= 0) throw new AppError('errors:not_enough_items', { have, item: contract.itemKey });
    await removeItem(tx, userId, contract.itemKey, amount);
    await tx
      .insert(contractContributions)
      .values({ contractId: contract.id, userId: String(userId), qty: amount })
      .onConflictDoUpdate({
        target: [contractContributions.contractId, contractContributions.userId],
        set: { qty: sql`${contractContributions.qty} + ${amount}` },
      });
    const delivered = contract.deliveredQty + amount;
    await tx.update(contracts).set({ deliveredQty: delivered }).where(eq(contracts.id, contract.id));
    await incStat(tx, userId, 'contract_items', amount);
    const item = getItem(contract.itemKey);
    await recordActivity(tx, {
      sector: item?.data?.sector ?? 'general',
      output: (Number(item?.sellValue ?? 1) * amount) / 10,
    });
    const xp = await addXp(tx, userId, Math.min(200, 5 + amount * 2), { source: 'contract' });
    let settlement = null;
    if (delivered >= contract.targetQty)
      settlement = await settle(tx, { ...contract, deliveredQty: delivered }, true);
    return { contract: { ...contract, deliveredQty: delivered }, amount, xp, settlement };
  });
  if (outcome.settlement) await afterFulfilled(outcome.contract, outcome.settlement);
  return outcome;
}

async function afterFulfilled(contract, settlement) {
  const buff = contract.buff ?? BUFFS[0];
  // The server-wide bonus is a community reward: one player filling a
  // contract alone still gets paid, but does not switch on a global buff.
  const community = settlement.payouts.length >= MIN_BUFF_CONTRIBUTORS;
  if (community)
    await startEffect({
      kind: buff.kind,
      multiplier: buff.multiplier,
      durationMs: 24 * 3_600_000,
      source: `contract:${contract.id}`,
      extend: true,
    });
  // the news story announces the global bonus, so solo contracts stay quiet
  if (community)
    await createNews(null, {
      kind: 'contract',
      headlineKey: 'news:contract_done',
      params: { item: contract.itemKey },
      data: {
        item: contract.itemKey,
        participants: settlement.payouts.length,
        buff: buff.kind,
        multiplier: buff.multiplier,
      },
      ttlHours: 24,
    });
  for (const payout of settlement.payouts) {
    await notify('contract_payout', {
      userId: payout.user.id,
      locale: userLocale(payout.user),
      item: contract.itemKey,
      amount: payout.amount,
      qty: payout.qty,
      fulfilled: true,
    });
  }
}

/** Worker: settles expired contracts and keeps three active. */
export async function rotateContracts({ db = getDb() } = {}) {
  const expired = await db
    .select()
    .from(contracts)
    .where(and(eq(contracts.status, 'active'), lte(contracts.endsAt, new Date())));
  for (const contract of expired) {
    const settlement = await db.transaction((tx) => settle(tx, contract, false));
    for (const payout of settlement.payouts) {
      await notify('contract_payout', {
        userId: payout.user.id,
        locale: userLocale(payout.user),
        item: contract.itemKey,
        amount: payout.amount,
        qty: payout.qty,
        fulfilled: false,
      });
    }
  }
  const active = await activeContracts(db);
  const created =
    active.length < ACTIVE_CONTRACTS ? await createContracts(db, ACTIVE_CONTRACTS - active.length) : [];
  return { expired: expired.length, created: created.length };
}

export async function contributionsOf(executor, userId, contractIds) {
  if (!contractIds.length) return new Map();
  const db = executor ?? getDb();
  const rows = await db
    .select()
    .from(contractContributions)
    .where(
      and(
        eq(contractContributions.userId, String(userId)),
        inArray(contractContributions.contractId, contractIds),
      ),
    );
  return new Map(rows.map((row) => [row.contractId, row.qty]));
}
