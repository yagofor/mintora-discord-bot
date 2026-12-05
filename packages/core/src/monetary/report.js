import { economySnapshots, supplyEvents } from '@mintora/db';
import { desc, gte, sql } from 'drizzle-orm';
import { getDb, one } from '../db.js';
import { getSystemBalances } from '../ledger/index.js';
import { bankRates, getMonetaryState } from './index.js';
import { inflation } from './model.js';

/**
 * Everything the central bank report (`/economy`, panel, daily post) shows.
 */
export async function economyReport({ hours = 24 * 7, db = getDb() } = {}) {
  const state = await getMonetaryState(db, { fresh: true });
  const since = new Date(Date.now() - hours * 3_600_000);
  const history = await db
    .select()
    .from(economySnapshots)
    .where(gte(economySnapshots.takenAt, since))
    .orderBy(economySnapshots.takenAt);
  const latest = history[history.length - 1] ?? null;
  const first = history[0] ?? null;
  const circulating = await one(
    db,
    sql`SELECT COALESCE(SUM(balance), 0) AS total FROM accounts WHERE owner_type = 'user'`,
  );
  const monthAgo = await one(
    db,
    sql`SELECT total_supply FROM economy_snapshots WHERE taken_at <= now() - interval '30 days' ORDER BY taken_at DESC LIMIT 1`,
  );
  // Live, not from the last snapshot: a stalled tick froze this at "1 active".
  const active = await one(
    db,
    sql`SELECT COUNT(*) AS n FROM users WHERE last_active_at > now() - interval '24 hours'`,
  );
  const events = await db.select().from(supplyEvents).orderBy(desc(supplyEvents.id)).limit(15);
  const system = await getSystemBalances(db);
  const supply30dAgo = monthAgo ? BigInt(monthAgo.total_supply) : (first?.totalSupply ?? state.totalSupply);
  return {
    state,
    rates: bankRates(),
    circulating: BigInt(circulating?.total ?? 0),
    system,
    latest,
    /** Hours since the last central bank tick; > 2 means the worker is stuck. */
    staleHours: latest ? (Date.now() - new Date(latest.takenAt).getTime()) / 3_600_000 : null,
    activeUsers24h: Number(active?.n ?? 0),
    history,
    events,
    cpiChange: first ? inflation(state.cpi, first.cpi) : 0,
    supplyChange30d: supply30dAgo > 0n ? Number(state.totalSupply - supply30dAgo) / Number(supply30dAgo) : 0,
    treasuryChange:
      first && first.treasury > 0n ? Number(state.treasury - first.treasury) / Number(first.treasury) : 0,
  };
}
