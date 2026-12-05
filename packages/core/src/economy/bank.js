import { deposits, userProperties } from '@mintora/db';
import { and, eq, sql } from 'drizzle-orm';
import { PROPERTY_MAP } from '../content/properties.js';
import { getDb, withTx } from '../db.js';
import { AppError, ValidationError } from '../errors.js';
import { sumItemData } from '../items/index.js';
import { bank, claimOperation, getUserBalances, post, wallet } from '../ledger/index.js';
import { bankRates, price } from '../monetary/index.js';
import { incStat } from '../progression/stats.js';
import { setting } from '../settings/index.js';
import { lockUser } from '../users/index.js';

/**
 * Bank accounts: safe from robbery, limited capacity (grows with level,
 * bank cards and real estate), daily interest linked to the policy rate.
 */

/** Real (CPI 100) capacity before items and property. */
export function baseCapacity(user) {
  const cfg = setting('bank');
  return Math.round(
    cfg.baseCapacity * (1 + (user.level - 1) * cfg.capacityPerLevel) * (1 + 0.25 * (user.prestige ?? 0)),
  );
}

/** Full nominal capacity of a user's bank account. */
export async function capacityOf(executor, user) {
  const db = executor ?? getDb();
  const itemBonus = await sumItemData(db, user.id, 'bankCapacity');
  const owned = await db
    .select({ key: userProperties.propertyKey })
    .from(userProperties)
    .where(eq(userProperties.userId, user.id));
  const propertyBonus = owned.reduce((sum, row) => sum + (PROPERTY_MAP.get(row.key)?.bankCapacity ?? 0), 0);
  return price(baseCapacity(user) + itemBonus + propertyBonus, { round: true });
}

export async function deposit({ userId, amount, operationId, guildId, tx }) {
  return withTx(tx, async (trx) => {
    await claimOperation(trx, operationId, 'deposit', userId);
    const user = await lockUser(trx, userId);
    const balances = await getUserBalances(trx, user.id);
    const capacity = await capacityOf(trx, user);
    const room = capacity - balances.bank;
    if (room <= 0n) throw new AppError('economy:bank.full', { capacity });
    const value = amount > room ? room : amount;
    if (value <= 0n) throw new ValidationError('errors:invalid_amount');
    await post(trx, [{ from: wallet(user.id), to: bank(user.id), amount: value, type: 'deposit' }], {
      userId: user.id,
      guildId,
    });
    await incStat(trx, user.id, 'deposited', Number(value));
    return {
      amount: value,
      capped: value < amount,
      capacity,
      bank: balances.bank + value,
      wallet: balances.wallet - value,
    };
  });
}

export async function withdraw({ userId, amount, operationId, guildId, tx }) {
  return withTx(tx, async (trx) => {
    await claimOperation(trx, operationId, 'withdraw', userId);
    const user = await lockUser(trx, userId);
    const balances = await getUserBalances(trx, user.id);
    if (amount <= 0n) throw new ValidationError('errors:invalid_amount');
    await post(trx, [{ from: bank(user.id), to: wallet(user.id), amount, type: 'withdraw' }], {
      userId: user.id,
      guildId,
    });
    return { amount, bank: balances.bank - amount, wallet: balances.wallet + amount };
  });
}

/** Overview for /bank. */
export async function bankOverview(user) {
  const db = getDb();
  const balances = await getUserBalances(db, user.id);
  const capacity = await capacityOf(db, user);
  const rates = bankRates();
  const [term] = await db
    .select({ total: sql`COALESCE(SUM(${deposits.principal}), 0)`, count: sql`COUNT(*)` })
    .from(deposits)
    .where(and(eq(deposits.userId, user.id), eq(deposits.status, 'active')));
  const interestBase = balances.bank < capacity ? balances.bank : capacity;
  const dailyInterest = (interestBase * BigInt(Math.round(rates.deposit * 10_000))) / 1_000_000n;
  return {
    ...balances,
    capacity,
    rates,
    dailyInterest,
    termTotal: BigInt(term?.total ?? 0),
    termCount: Number(term?.count ?? 0),
  };
}
