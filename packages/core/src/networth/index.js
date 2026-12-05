import { users } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { BUSINESS_MAP } from '../content/businesses.js';
import { PROPERTY_MAP } from '../content/properties.js';
import { getDb, one } from '../db.js';
import { monetarySnapshot } from '../monetary/index.js';

/**
 * Net worth = cash + bank + term deposits + portfolio + real estate +
 * businesses − debt. Cached on `users.net_worth` for leaderboards.
 */
export async function computeNetWorth(executor, userId) {
  const db = executor ?? getDb();
  const id = String(userId);
  const row = await one(
    db,
    sql`SELECT
      (SELECT COALESCE(SUM(balance), 0) FROM accounts WHERE owner_type = 'user' AND owner_id = ${id}) AS cash,
      (SELECT COALESCE(SUM(principal), 0) FROM deposits WHERE user_id = ${id} AND status = 'active') AS deposits,
      (SELECT COALESCE(SUM(h.shares * c.price), 0)::bigint FROM stock_holdings h JOIN companies c ON c.ticker = h.ticker WHERE h.user_id = ${id}) AS portfolio,
      (SELECT COALESCE(SUM(outstanding), 0) FROM loans WHERE user_id = ${id} AND status IN ('active', 'overdue')) AS debt`,
  );
  const cpi = monetarySnapshot().cpi / 100;
  const properties = await db.execute(sql`SELECT property_key FROM user_properties WHERE user_id = ${id}`);
  const propertyValue = properties.rows.reduce(
    (sum, entry) => sum + (PROPERTY_MAP.get(entry.property_key)?.price ?? 0) * cpi,
    0,
  );
  const businesses = await db.execute(
    sql`SELECT business_key, level FROM user_businesses WHERE user_id = ${id}`,
  );
  const businessValue = businesses.rows.reduce((sum, entry) => {
    const def = BUSINESS_MAP.get(entry.business_key);
    return sum + (def ? def.cost * cpi * (0.6 + 0.2 * (entry.level - 1)) : 0);
  }, 0);
  const parts = {
    cash: BigInt(row?.cash ?? 0),
    deposits: BigInt(row?.deposits ?? 0),
    portfolio: BigInt(row?.portfolio ?? 0),
    property: BigInt(Math.round(propertyValue)),
    business: BigInt(Math.round(businessValue)),
    debt: BigInt(row?.debt ?? 0),
  };
  const total = parts.cash + parts.deposits + parts.portfolio + parts.property + parts.business - parts.debt;
  return { ...parts, total: total > 0n ? total : 0n };
}

export async function refreshNetWorth(executor, userId) {
  const db = executor ?? getDb();
  const result = await computeNetWorth(db, userId);
  await db
    .update(users)
    .set({ netWorth: result.total })
    .where(eq(users.id, String(userId)));
  return result;
}

/** Batch refresh for users active in the last `hours` (worker). */
export async function refreshActiveNetWorths(executor, { hours = 1, limit = 5000 } = {}) {
  const db = executor ?? getDb();
  const result = await db.execute(
    sql`SELECT id FROM users WHERE last_active_at > now() - (${hours} || ' hours')::interval ORDER BY last_active_at DESC LIMIT ${limit}`,
  );
  for (const row of result.rows) await refreshNetWorth(db, row.id).catch(() => {});
  return result.rows.length;
}
