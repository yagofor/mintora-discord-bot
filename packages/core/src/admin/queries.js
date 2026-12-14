import {
  auditLogs,
  banAppeals,
  bans,
  commandLogs,
  companies,
  cooldowns,
  deposits,
  economySnapshots,
  errorLogs,
  eventParticipants,
  giveaways,
  globalEffects,
  guildBlacklist,
  guildConfigs,
  guildUsers,
  insurancePolicies,
  inventory,
  items as itemsTable,
  jobRuns,
  liveEvents,
  loans,
  marketState,
  monetaryProposals,
  securityFlags,
  shardStatus,
  stockHoldings,
  supplyEvents,
  tickets,
  transactions,
  userAchievements,
  userBusinesses,
  userPets,
  userProperties,
  userQuests,
  userStats,
  users,
} from '@mintora/db';
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { getDb, rows } from '../db.js';
import { getUserBalances } from '../ledger/index.js';
import { getActiveBan } from '../moderation/bans.js';
import { getStaff } from '../staff/index.js';

/**
 * Read models for the web panel. Everything returns plain rows; amounts
 * stay BigInt (the panel converts them before handing them to the client).
 */

const clampLimit = (limit, max = 200) => Math.max(1, Math.min(max, Number(limit) || 25));
const escapeLike = (value) => String(value).replace(/[\\%_]/g, (char) => `\\${char}`);
const isSnowflake = (value) => /^\d{5,22}$/.test(String(value ?? ''));

/* ───────────────────────────── Users ───────────────────────────── */

const USER_SORTS = {
  recent: desc(users.lastActiveAt),
  networth: desc(users.netWorth),
  level: desc(users.level),
  new: desc(users.createdAt),
};

/** Search by id (exact / prefix) or name; sorted list for the users page. */
export async function searchUsers({ query = '', sort = 'recent', limit = 25, offset = 0 } = {}) {
  const db = getDb();
  const text = String(query ?? '').trim();
  let where;
  if (text) {
    const like = `%${escapeLike(text)}%`;
    where = isSnowflake(text)
      ? or(eq(users.id, text), ilike(users.id, `${escapeLike(text)}%`))
      : or(
          ilike(users.username, like),
          ilike(users.displayName, like),
          eq(users.referralCode, text.toUpperCase()),
        );
  }
  const list = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      avatar: users.avatar,
      level: users.level,
      prestige: users.prestige,
      netWorth: users.netWorth,
      frozen: users.frozen,
      createdAt: users.createdAt,
      lastActiveAt: users.lastActiveAt,
    })
    .from(users)
    .where(where)
    .orderBy(USER_SORTS[sort] ?? USER_SORTS.recent, asc(users.id))
    .limit(clampLimit(limit))
    .offset(Math.max(0, offset));
  const [{ total }] = await db.select({ total: count() }).from(users).where(where);
  const banned = list.length
    ? await db
        .select({ userId: bans.userId })
        .from(bans)
        .where(
          and(
            inArray(
              bans.userId,
              list.map((row) => row.id),
            ),
            eq(bans.active, true),
            or(isNull(bans.expiresAt), gt(bans.expiresAt, new Date())),
          ),
        )
    : [];
  const bannedIds = new Set(banned.map((row) => row.userId));
  return { users: list.map((row) => ({ ...row, banned: bannedIds.has(row.id) })), total: Number(total) };
}

/** Everything the user detail page shows, in one call. */
export async function userDetail(userId) {
  const db = getDb();
  const id = String(userId);
  const [user] = await db.select().from(users).where(eq(users.id, id));
  if (!user) return null;
  const byUser = (table) => eq(table.userId, id);
  // Sequential on purpose: a single pool client per request keeps the panel light.
  const balances = await getUserBalances(db, id);
  const ban = await getActiveBan(id, db);
  const banList = await db.select().from(bans).where(byUser(bans)).orderBy(desc(bans.id)).limit(20);
  const appeals = await db
    .select()
    .from(banAppeals)
    .where(byUser(banAppeals))
    .orderBy(desc(banAppeals.id))
    .limit(10);
  const staffRecord = await getStaff(id, db);
  const items = await db
    .select({
      id: inventory.id,
      itemKey: inventory.itemKey,
      quantity: inventory.quantity,
      instance: inventory.instance,
      durability: inventory.durability,
      serial: inventory.serial,
      acquiredAt: inventory.acquiredAt,
      emoji: itemsTable.emoji,
      category: itemsTable.category,
      rarity: itemsTable.rarity,
      sellValue: itemsTable.sellValue,
    })
    .from(inventory)
    .leftJoin(itemsTable, eq(itemsTable.key, inventory.itemKey))
    .where(byUser(inventory))
    .orderBy(asc(itemsTable.category), asc(inventory.itemKey));
  const holdings = await db
    .select({
      ticker: stockHoldings.ticker,
      shares: stockHoldings.shares,
      avgCost: stockHoldings.avgCost,
      price: companies.price,
      name: companies.name,
      emoji: companies.emoji,
    })
    .from(stockHoldings)
    .leftJoin(companies, eq(companies.ticker, stockHoldings.ticker))
    .where(and(byUser(stockHoldings), gt(stockHoldings.shares, 0)));
  const loanList = await db.select().from(loans).where(byUser(loans)).orderBy(desc(loans.id)).limit(10);
  const depositList = await db
    .select()
    .from(deposits)
    .where(byUser(deposits))
    .orderBy(desc(deposits.id))
    .limit(10);
  const policies = await db
    .select()
    .from(insurancePolicies)
    .where(byUser(insurancePolicies))
    .orderBy(desc(insurancePolicies.id))
    .limit(10);
  const properties = await db.select().from(userProperties).where(byUser(userProperties));
  const businesses = await db.select().from(userBusinesses).where(byUser(userBusinesses));
  const pets = await db.select().from(userPets).where(byUser(userPets));
  const quests = await db
    .select()
    .from(userQuests)
    .where(byUser(userQuests))
    .orderBy(desc(userQuests.id))
    .limit(12);
  const achievements = await db
    .select()
    .from(userAchievements)
    .where(byUser(userAchievements))
    .orderBy(desc(userAchievements.tier));
  const stats = await db.select().from(userStats).where(byUser(userStats)).orderBy(asc(userStats.stat));
  const activeCooldowns = await db
    .select()
    .from(cooldowns)
    .where(and(byUser(cooldowns), gt(cooldowns.expiresAt, new Date())))
    .orderBy(asc(cooldowns.expiresAt));
  const flags = await db
    .select()
    .from(securityFlags)
    .where(byUser(securityFlags))
    .orderBy(desc(securityFlags.id))
    .limit(20);
  const commands = await db
    .select()
    .from(commandLogs)
    .where(byUser(commandLogs))
    .orderBy(desc(commandLogs.id))
    .limit(30);
  const guilds = await db
    .select({
      guildId: guildUsers.guildId,
      commands: guildUsers.commands,
      lastSeenAt: guildUsers.lastSeenAt,
      name: guildConfigs.name,
    })
    .from(guildUsers)
    .leftJoin(guildConfigs, eq(guildConfigs.guildId, guildUsers.guildId))
    .where(byUser(guildUsers))
    .orderBy(desc(guildUsers.lastSeenAt))
    .limit(20);
  const auditTrail = await db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.targetType, 'user'), eq(auditLogs.targetId, id)))
    .orderBy(desc(auditLogs.id))
    .limit(30);
  return {
    user,
    balances,
    ban,
    bans: banList,
    appeals,
    staff: staffRecord,
    inventory: items,
    holdings,
    loans: loanList,
    deposits: depositList,
    policies,
    properties,
    businesses,
    pets,
    quests,
    achievements,
    stats,
    cooldowns: activeCooldowns,
    flags,
    commands,
    guilds,
    audit: auditTrail,
  };
}

/* ───────────────────────────── Ledger explorer ───────────────────────────── */

/**
 * Filtered transactions with both account owners resolved.
 * @param {{ userId?: string, type?: string, minAmount?: bigint|number|string, since?: Date, until?: Date, limit?: number, offset?: number }} [filters]
 */
export async function listTransactions(filters = {}) {
  const conditions = [sql`TRUE`];
  if (filters.userId) {
    const userId = String(filters.userId);
    conditions.push(
      sql`(t.user_id = ${userId} OR t.counterparty_id = ${userId} OR (af.owner_type = 'user' AND af.owner_id = ${userId}) OR (at.owner_type = 'user' AND at.owner_id = ${userId}))`,
    );
  }
  if (filters.type) conditions.push(sql`t.type = ${String(filters.type)}`);
  if (filters.minAmount) conditions.push(sql`t.amount >= ${BigInt(filters.minAmount)}`);
  if (filters.since) conditions.push(sql`t.created_at >= ${filters.since}`);
  if (filters.until) conditions.push(sql`t.created_at <= ${filters.until}`);
  const where = sql.join(conditions, sql` AND `);
  const limit = clampLimit(filters.limit, 10_000);
  const list = await rows(
    getDb(),
    sql`SELECT t.id, t.type, t.amount, t.user_id, t.counterparty_id, t.guild_id, t.actor_id, t.meta,
               t.created_at, t.reversed_by_id,
               af.owner_type AS from_type, af.owner_id AS from_owner, af.kind AS from_kind,
               at.owner_type AS to_type, at.owner_id AS to_owner, at.kind AS to_kind
        FROM transactions t
        LEFT JOIN accounts af ON af.id = t.from_account_id
        LEFT JOIN accounts at ON at.id = t.to_account_id
        WHERE ${where}
        ORDER BY t.id DESC
        LIMIT ${limit} OFFSET ${Math.max(0, Number(filters.offset) || 0)}`,
  );
  return list.map((row) => ({
    id: Number(row.id),
    type: row.type,
    amount: BigInt(row.amount),
    userId: row.user_id,
    counterpartyId: row.counterparty_id,
    guildId: row.guild_id,
    actorId: row.actor_id,
    meta: row.meta ?? {},
    createdAt: new Date(row.created_at),
    reversedById: row.reversed_by_id === null ? null : Number(row.reversed_by_id),
    from: row.from_owner ? { type: row.from_type, owner: row.from_owner, kind: row.from_kind } : null,
    to: row.to_owner ? { type: row.to_type, owner: row.to_owner, kind: row.to_kind } : null,
  }));
}

/** Distinct transaction types seen in the last 30 days (filter dropdown). */
export async function transactionTypes() {
  const list = await rows(
    getDb(),
    sql`SELECT DISTINCT type FROM transactions WHERE created_at > now() - interval '30 days' ORDER BY type`,
  );
  return list.map((row) => row.type);
}

/* ───────────────────────────── Logs ───────────────────────────── */

export async function listCommandLogs({ userId, command, failed, limit = 50, offset = 0 } = {}) {
  const filters = [];
  if (userId) filters.push(eq(commandLogs.userId, String(userId)));
  if (command) filters.push(ilike(commandLogs.command, `${escapeLike(command)}%`));
  if (failed) filters.push(eq(commandLogs.success, false));
  return getDb()
    .select()
    .from(commandLogs)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(commandLogs.id))
    .limit(clampLimit(limit))
    .offset(Math.max(0, offset));
}

export async function listAuditLogs({ actorId, action, targetId, limit = 50, offset = 0 } = {}) {
  const filters = [];
  if (actorId) filters.push(eq(auditLogs.actorId, String(actorId)));
  if (action) filters.push(ilike(auditLogs.action, `${escapeLike(action)}%`));
  if (targetId) filters.push(eq(auditLogs.targetId, String(targetId)));
  return getDb()
    .select()
    .from(auditLogs)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(auditLogs.id))
    .limit(clampLimit(limit))
    .offset(Math.max(0, offset));
}

export async function listErrorLogs({ source, limit = 50, offset = 0 } = {}) {
  return getDb()
    .select()
    .from(errorLogs)
    .where(source ? eq(errorLogs.source, source) : undefined)
    .orderBy(desc(errorLogs.id))
    .limit(clampLimit(limit))
    .offset(Math.max(0, offset));
}

export async function listSecurityFlags({ status = 'open', limit = 50, offset = 0 } = {}) {
  return getDb()
    .select({
      flag: securityFlags,
      username: users.username,
    })
    .from(securityFlags)
    .leftJoin(users, eq(users.id, securityFlags.userId))
    .where(status === 'all' ? undefined : eq(securityFlags.status, status))
    .orderBy(desc(securityFlags.severity), desc(securityFlags.id))
    .limit(clampLimit(limit))
    .offset(Math.max(0, offset));
}

/* ───────────────────────────── Guilds ───────────────────────────── */

export async function listGuilds({ query = '', active = true, limit = 50, offset = 0 } = {}) {
  const db = getDb();
  const filters = [];
  if (active !== null && active !== undefined) filters.push(eq(guildConfigs.active, Boolean(active)));
  const text = String(query ?? '').trim();
  if (text)
    filters.push(
      isSnowflake(text) ? eq(guildConfigs.guildId, text) : ilike(guildConfigs.name, `%${escapeLike(text)}%`),
    );
  const where = filters.length ? and(...filters) : undefined;
  const list = await db
    .select({
      guild: guildConfigs,
      players: sql`(SELECT COUNT(*)::int FROM guild_users g WHERE g.guild_id = ${guildConfigs.guildId})`,
    })
    .from(guildConfigs)
    .where(where)
    .orderBy(desc(guildConfigs.memberCount), asc(guildConfigs.guildId))
    .limit(clampLimit(limit))
    .offset(Math.max(0, offset));
  const [{ total }] = await db.select({ total: count() }).from(guildConfigs).where(where);
  return {
    guilds: list.map((row) => ({ ...row.guild, players: Number(row.players) })),
    total: Number(total),
  };
}

export async function listBlacklist() {
  return getDb().select().from(guildBlacklist).orderBy(desc(guildBlacklist.createdAt));
}

/* ───────────────────────────── Dashboard ───────────────────────────── */

/** Counters, health and pending work for the dashboard. */
export async function dashboardStats() {
  const db = getDb();
  const [counters] = await rows(
    db,
    sql`SELECT
          (SELECT COUNT(*)::int FROM users) AS users,
          (SELECT COUNT(*)::int FROM users WHERE last_active_at > now() - interval '24 hours') AS active24h,
          (SELECT COUNT(*)::int FROM users WHERE created_at > now() - interval '24 hours') AS new24h,
          (SELECT COUNT(*)::int FROM guild_configs WHERE active) AS guilds,
          (SELECT COUNT(*)::int FROM transactions WHERE created_at > now() - interval '24 hours') AS tx24h,
          (SELECT COALESCE(SUM(amount), 0) FROM transactions WHERE created_at > now() - interval '24 hours'
             AND from_account_id IS NOT NULL AND to_account_id IS NOT NULL) AS volume24h,
          (SELECT COUNT(*)::int FROM command_logs WHERE created_at > now() - interval '24 hours') AS commands24h,
          (SELECT COUNT(*)::int FROM command_logs WHERE created_at > now() - interval '24 hours' AND NOT success) AS failed24h,
          (SELECT COUNT(*)::int FROM error_logs WHERE created_at > now() - interval '24 hours') AS errors24h,
          (SELECT COUNT(*)::int FROM ban_appeals WHERE status = 'pending') AS appeals,
          (SELECT COUNT(*)::int FROM monetary_proposals WHERE status = 'pending') AS proposals,
          (SELECT COUNT(*)::int FROM security_flags WHERE status = 'open') AS flags,
          (SELECT COUNT(*)::int FROM tickets WHERE status <> 'closed') AS tickets,
          (SELECT COUNT(*)::int FROM bans WHERE active) AS bans,
          (SELECT COALESCE(SUM(bet), 0) FROM casino_rounds WHERE created_at > now() - interval '24 hours') AS wagered24h,
          (SELECT COALESCE(SUM(payout), 0) FROM casino_rounds WHERE created_at > now() - interval '24 hours') AS paid24h`,
  );
  const shards = await db.select().from(shardStatus).orderBy(asc(shardStatus.shardId));
  const jobs = await db.select().from(jobRuns).orderBy(asc(jobRuns.name));
  const hourly = await rows(
    db,
    sql`SELECT date_trunc('hour', created_at) AS hour, COUNT(*)::int AS commands
        FROM command_logs WHERE created_at > now() - interval '24 hours'
        GROUP BY 1 ORDER BY 1`,
  );
  const topCommands = await rows(
    db,
    sql`SELECT command, COUNT(*)::int AS uses, ROUND(AVG(latency_ms))::int AS latency
        FROM command_logs WHERE created_at > now() - interval '24 hours'
        GROUP BY command ORDER BY uses DESC LIMIT 8`,
  );
  const wagered = BigInt(counters?.wagered24h ?? 0);
  const paid = BigInt(counters?.paid24h ?? 0);
  return {
    users: Number(counters?.users ?? 0),
    active24h: Number(counters?.active24h ?? 0),
    new24h: Number(counters?.new24h ?? 0),
    guilds: Number(counters?.guilds ?? 0),
    tx24h: Number(counters?.tx24h ?? 0),
    volume24h: BigInt(counters?.volume24h ?? 0),
    commands24h: Number(counters?.commands24h ?? 0),
    failed24h: Number(counters?.failed24h ?? 0),
    errors24h: Number(counters?.errors24h ?? 0),
    pending: {
      appeals: Number(counters?.appeals ?? 0),
      proposals: Number(counters?.proposals ?? 0),
      flags: Number(counters?.flags ?? 0),
      tickets: Number(counters?.tickets ?? 0),
    },
    activeBans: Number(counters?.bans ?? 0),
    casino24h: { wagered, paid, houseProfit: wagered - paid },
    shards,
    jobs,
    hourly: hourly.map((row) => ({ hour: new Date(row.hour), commands: Number(row.commands) })),
    topCommands: topCommands.map((row) => ({
      command: row.command,
      uses: Number(row.uses),
      latency: row.latency === null ? null : Number(row.latency),
    })),
  };
}

/** Newest commands and transactions after the given ids (live feed). */
export async function liveFeed({ afterCommand = 0, afterTx = 0, limit = 20 } = {}) {
  const db = getDb();
  const size = clampLimit(limit, 50);
  const commandRows = await db
    .select({
      id: commandLogs.id,
      command: commandLogs.command,
      userId: commandLogs.userId,
      success: commandLogs.success,
      latencyMs: commandLogs.latencyMs,
      createdAt: commandLogs.createdAt,
    })
    .from(commandLogs)
    .where(gt(commandLogs.id, Number(afterCommand) || 0))
    .orderBy(desc(commandLogs.id))
    .limit(size);
  const txRows = await rows(
    db,
    sql`SELECT id, type, amount, user_id, created_at FROM transactions
        WHERE id > ${Number(afterTx) || 0} ORDER BY id DESC LIMIT ${size}`,
  );
  return {
    commands: commandRows,
    transactions: txRows.map((row) => ({
      id: Number(row.id),
      type: row.type,
      amount: BigInt(row.amount),
      userId: row.user_id,
      createdAt: new Date(row.created_at),
    })),
  };
}

/** Last ids, so a new live feed connection starts "now". */
export async function liveCursor() {
  const [row] = await rows(
    getDb(),
    sql`SELECT (SELECT COALESCE(MAX(id), 0) FROM command_logs) AS command,
               (SELECT COALESCE(MAX(id), 0) FROM transactions) AS tx`,
  );
  return { afterCommand: Number(row?.command ?? 0), afterTx: Number(row?.tx ?? 0) };
}

/* ───────────────────────────── Economy ───────────────────────────── */

export async function listProposals({ status = 'pending', limit = 20 } = {}) {
  return getDb()
    .select()
    .from(monetaryProposals)
    .where(status === 'all' ? undefined : eq(monetaryProposals.status, status))
    .orderBy(desc(monetaryProposals.id))
    .limit(clampLimit(limit));
}

export async function listSupplyEvents({ limit = 30 } = {}) {
  return getDb().select().from(supplyEvents).orderBy(desc(supplyEvents.id)).limit(clampLimit(limit));
}

/** Snapshots thinned to at most `points` rows for charts. */
export async function chartSnapshots({ hours = 24 * 7, points = 120 } = {}) {
  const list = await getDb()
    .select()
    .from(economySnapshots)
    .where(gte(economySnapshots.takenAt, new Date(Date.now() - hours * 3_600_000)))
    .orderBy(asc(economySnapshots.takenAt));
  if (list.length <= points) return list;
  const step = list.length / points;
  return Array.from({ length: points }, (_, index) => list[Math.floor(index * step)]).concat(list.at(-1));
}

/** Richest accounts and money distribution (economy page). */
export async function wealthDistribution() {
  const db = getDb();
  const [buckets] = await rows(
    db,
    sql`SELECT
          COUNT(*) FILTER (WHERE net_worth < 10000)::int AS b0,
          COUNT(*) FILTER (WHERE net_worth >= 10000 AND net_worth < 100000)::int AS b1,
          COUNT(*) FILTER (WHERE net_worth >= 100000 AND net_worth < 1000000)::int AS b2,
          COUNT(*) FILTER (WHERE net_worth >= 1000000 AND net_worth < 10000000)::int AS b3,
          COUNT(*) FILTER (WHERE net_worth >= 10000000)::int AS b4
        FROM users`,
  );
  const top = await db
    .select({ id: users.id, username: users.username, netWorth: users.netWorth })
    .from(users)
    .orderBy(desc(users.netWorth))
    .limit(10);
  return {
    buckets: ['<10k', '10k–100k', '100k–1M', '1M–10M', '≥10M'].map((label, index) => ({
      label,
      value: Number(buckets?.[`b${index}`] ?? 0),
    })),
    top,
  };
}

/* ───────────────────────────── Market, items ───────────────────────────── */

export async function listCompaniesAdmin() {
  return getDb().select().from(companies).orderBy(asc(companies.kind), asc(companies.ticker));
}

export async function listMarketState() {
  return getDb().select().from(marketState);
}

export async function listItemsAdmin({ category, query } = {}) {
  const filters = [];
  if (category) filters.push(eq(itemsTable.category, category));
  if (query) filters.push(ilike(itemsTable.key, `%${escapeLike(query)}%`));
  return getDb()
    .select()
    .from(itemsTable)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(asc(itemsTable.category), asc(itemsTable.sortOrder), asc(itemsTable.key));
}

export async function itemCategories() {
  const list = await rows(getDb(), sql`SELECT DISTINCT category FROM items ORDER BY category`);
  return list.map((row) => row.category);
}

/* ───────────────────────────── Support server ───────────────────────────── */

export async function listGiveaways({ status, limit = 20 } = {}) {
  return getDb()
    .select()
    .from(giveaways)
    .where(status ? eq(giveaways.status, status) : undefined)
    .orderBy(desc(giveaways.id))
    .limit(clampLimit(limit));
}

export async function listLiveEvents({ status, limit = 20 } = {}) {
  const list = await getDb()
    .select({
      event: liveEvents,
      participants: sql`(SELECT COUNT(*)::int FROM ${eventParticipants} p WHERE p.event_id = ${liveEvents.id})`,
    })
    .from(liveEvents)
    .where(status ? eq(liveEvents.status, status) : undefined)
    .orderBy(desc(liveEvents.id))
    .limit(clampLimit(limit));
  return list.map((row) => ({ ...row.event, participants: Number(row.participants) }));
}

export async function listEffects({ activeOnly = false, limit = 20 } = {}) {
  const now = new Date();
  return getDb()
    .select()
    .from(globalEffects)
    .where(activeOnly ? and(lte(globalEffects.startsAt, now), gt(globalEffects.endsAt, now)) : undefined)
    .orderBy(desc(globalEffects.id))
    .limit(clampLimit(limit));
}

export async function listTickets({ status = 'open', limit = 30 } = {}) {
  return getDb()
    .select({ ticket: tickets, username: users.username })
    .from(tickets)
    .leftJoin(users, eq(users.id, tickets.userId))
    .where(
      status === 'all'
        ? undefined
        : status === 'open'
          ? sql`${tickets.status} <> 'closed'`
          : eq(tickets.status, status),
    )
    .orderBy(desc(tickets.id))
    .limit(clampLimit(limit));
}

/** Users keyed by id (names for tables). */
export async function namesFor(ids) {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  if (!unique.length) return {};
  const list = await getDb()
    .select({ id: users.id, username: users.username, displayName: users.displayName })
    .from(users)
    .where(inArray(users.id, unique));
  return Object.fromEntries(list.map((row) => [row.id, row.displayName || row.username || row.id]));
}

/** Small counters for the public landing page. */
export async function publicStats() {
  const [row] = await rows(
    getDb(),
    sql`SELECT
          (SELECT COUNT(*)::int FROM users) AS players,
          (SELECT COUNT(*)::int FROM users WHERE last_active_at > now() - interval '24 hours') AS active,
          (SELECT COUNT(*)::int FROM guild_configs WHERE active) AS servers,
          (SELECT COUNT(*)::int FROM transactions WHERE created_at > now() - interval '24 hours') AS transactions`,
  );
  return {
    players: Number(row?.players ?? 0),
    active: Number(row?.active ?? 0),
    servers: Number(row?.servers ?? 0),
    transactions: Number(row?.transactions ?? 0),
  };
}

/** Bans by id (appeal queue context). */
export async function bansByIds(ids) {
  const unique = [...new Set(ids.map(Number).filter(Number.isFinite))];
  if (!unique.length) return {};
  const list = await getDb().select().from(bans).where(inArray(bans.id, unique));
  return Object.fromEntries(list.map((row) => [row.id, row]));
}

/* ───────────────────────────── top.gg votes ───────────────────────────── */

const VOTE_ACTION = 'topgg.vote';

/** Webhook deliveries from top.gg (credited, duplicate, unknown player, test). */
export async function listVoteLogs({ userId, status, limit = 50, offset = 0 } = {}) {
  const filters = [eq(auditLogs.action, VOTE_ACTION)];
  if (userId) filters.push(eq(auditLogs.actorId, String(userId)));
  if (status) filters.push(sql`${auditLogs.after}->>'status' = ${String(status)}`);
  return getDb()
    .select()
    .from(auditLogs)
    .where(and(...filters))
    .orderBy(desc(auditLogs.id))
    .limit(clampLimit(limit))
    .offset(Math.max(0, offset));
}

/** Vote counters for the panel: last 24 h / 7 days, voters and coins paid. */
export async function voteSummary() {
  const [row] = await rows(
    getDb(),
    sql`SELECT
          COUNT(*) FILTER (WHERE created_at > now() - interval '24 hours') AS day,
          COUNT(*) FILTER (WHERE created_at > now() - interval '7 days') AS week,
          COUNT(DISTINCT actor_id) FILTER (WHERE created_at > now() - interval '7 days') AS voters,
          COUNT(*) AS total
        FROM ${auditLogs} WHERE action = ${VOTE_ACTION} AND after->>'status' = 'credited'`,
  );
  const [paid] = await rows(
    getDb(),
    sql`SELECT COALESCE(SUM(amount), 0) AS coins FROM ${transactions}
        WHERE type = 'vote_reward' AND created_at > now() - interval '7 days'`,
  );
  return {
    day: Number(row?.day ?? 0),
    week: Number(row?.week ?? 0),
    voters: Number(row?.voters ?? 0),
    total: Number(row?.total ?? 0),
    coinsWeek: BigInt(paid?.coins ?? 0),
  };
}
