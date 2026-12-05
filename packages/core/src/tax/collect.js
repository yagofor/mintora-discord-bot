import { userProperties, users } from '@mintora/db';
import { and, eq, gt, sql } from 'drizzle-orm';
import { PROPERTY_MAP } from '../content/properties.js';
import { getDb, one } from '../db.js';
import { bank, getUserBalances, post, wallet } from '../ledger/index.js';
import { price } from '../monetary/index.js';
import { notify } from '../ports/notifier.js';
import { incStat } from '../progression/stats.js';
import { setting } from '../settings/index.js';
import { userLocale } from '../users/index.js';
import { mulRate } from '../util/money.js';
import { taxLegs } from './index.js';

const MIN_POPULATION_FOR_PERCENTILE = 200;

/** Takes up to `amount` from bank first, then wallet. Returns legs + collected amount. */
async function takeFromBalances(tx, userId, amount, type, meta) {
  const balances = await getUserBalances(tx, userId);
  const fromBank = balances.bank >= amount ? amount : balances.bank;
  const rest = amount - fromBank;
  const fromWallet = balances.wallet >= rest ? rest : balances.wallet;
  const legs = [
    ...taxLegs(bank(userId), fromBank, type, meta),
    ...taxLegs(wallet(userId), fromWallet, type, meta),
  ];
  return { legs, collected: fromBank + fromWallet };
}

/**
 * Weekly wealth tax on the richest players (above the configured percentile
 * and an inflation-indexed minimum). Keeps hoarded money circulating.
 */
export async function collectWealthTax({ db = getDb() } = {}) {
  const cfg = setting('taxes').wealth;
  const row = await one(
    db,
    sql`SELECT percentile_disc(${cfg.percentile}) WITHIN GROUP (ORDER BY net_worth) AS p, COUNT(*) AS n
        FROM ${users} WHERE net_worth > 0`,
  );
  // The percentile is only meaningful with a real population; small economies use the indexed minimum.
  const percentileValue = Number(row?.n ?? 0) >= MIN_POPULATION_FOR_PERCENTILE ? BigInt(row?.p ?? 0) : 0n;
  const minimum = price(cfg.minThreshold);
  const threshold = percentileValue > minimum ? percentileValue : minimum;
  const cap = price(cfg.maxPerWeek);
  const rich = await db
    .select()
    .from(users)
    .where(and(gt(users.netWorth, threshold), eq(users.frozen, false)));
  let total = 0n;
  for (const user of rich) {
    const due = mulRate(user.netWorth - threshold, cfg.rate);
    const amount = due > cap ? cap : due;
    if (amount <= 0n) continue;
    const collected = await db.transaction(async (tx) => {
      const { legs, collected: value } = await takeFromBalances(tx, user.id, amount, 'tax_wealth', {
        threshold: threshold.toString(),
      });
      if (value > 0n) {
        await post(tx, legs, { userId: user.id });
        await incStat(tx, user.id, 'taxes_paid', Number(value));
      }
      return value;
    });
    total += collected;
    if (collected > 0n) {
      await notify('wealth_tax', {
        userId: user.id,
        locale: userLocale(user),
        amount: collected,
        threshold,
        rate: cfg.rate,
      });
    }
  }
  return { threshold, payers: rich.length, total };
}

/** Weekly property tax: a share of each property's current value. */
export async function collectPropertyTax({ db = getDb() } = {}) {
  const rate = setting('taxes').property;
  const owned = await db.select().from(userProperties);
  const byUser = new Map();
  for (const entry of owned) {
    const property = PROPERTY_MAP.get(entry.propertyKey);
    if (!property) continue;
    const due = mulRate(price(property.price), rate);
    byUser.set(entry.userId, (byUser.get(entry.userId) ?? 0n) + due);
  }
  let total = 0n;
  for (const [userId, amount] of byUser) {
    total += await db.transaction(async (tx) => {
      const { legs, collected } = await takeFromBalances(tx, userId, amount, 'tax_property', {});
      if (collected > 0n) {
        await post(tx, legs, { userId });
        await incStat(tx, userId, 'taxes_paid', Number(collected));
      }
      return collected;
    });
  }
  return { owners: byUser.size, total };
}
