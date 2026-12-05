import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { big, createdAt, id, money, ts, updatedAt, zero } from './_helpers.js';

/** Every Discord user that has interacted with the bot. */
export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull().default(''),
    displayName: text('display_name'),
    avatar: text('avatar'),
    locale: text('locale'),
    detectedLocale: text('detected_locale'),
    discordCreatedAt: ts('discord_created_at'),
    createdAt: createdAt(),
    lastActiveAt: ts('last_active_at').notNull().defaultNow(),

    level: integer('level').notNull().default(1),
    xp: integer('xp').notNull().default(0),
    totalXp: big('total_xp').notNull().default(0),
    prestige: integer('prestige').notNull().default(0),

    energy: integer('energy').notNull().default(100),
    energyMax: integer('energy_max').notNull().default(100),
    energyUpdatedAt: ts('energy_updated_at').notNull().defaultNow(),

    jobKey: text('job_key'),

    dailyStreak: integer('daily_streak').notNull().default(0),
    bestStreak: integer('best_streak').notNull().default(0),
    lastDailyAt: ts('last_daily_at'),
    streakFreezes: integer('streak_freezes').notNull().default(0),

    creditScore: integer('credit_score').notNull().default(600),
    reputation: integer('reputation').notNull().default(0),
    passive: boolean('passive').notNull().default(true),
    passiveChangedAt: ts('passive_changed_at'),
    jailedUntil: ts('jailed_until'),
    bankruptUntil: ts('bankrupt_until'),
    frozen: boolean('frozen').notNull().default(false),

    netWorth: money('net_worth').notNull().default(zero),
    weeklyEarned: money('weekly_earned').notNull().default(zero),
    weekKey: text('week_key'),

    referralCode: text('referral_code').unique(),
    referredBy: text('referred_by'),

    equipment: jsonb('equipment').notNull().default({}),
    profile: jsonb('profile').notNull().default({}),
    settings: jsonb('settings').notNull().default({}),
    flags: jsonb('flags').notNull().default({}),
  },
  (t) => [
    index('users_net_worth_idx').on(t.netWorth),
    index('users_level_idx').on(t.prestige, t.level, t.totalXp),
    index('users_weekly_idx').on(t.weeklyEarned),
    index('users_streak_idx').on(t.dailyStreak),
    index('users_last_active_idx').on(t.lastActiveAt),
  ],
);

/** Ledger accounts. Every coin in existence sits in exactly one account. */
export const accounts = pgTable(
  'accounts',
  {
    id: id(),
    ownerType: text('owner_type').notNull(),
    ownerId: text('owner_id').notNull(),
    kind: text('kind').notNull(),
    balance: money('balance').notNull().default(zero),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('accounts_owner_kind_uq').on(t.ownerType, t.ownerId, t.kind),
    index('accounts_kind_balance_idx').on(t.kind, t.balance),
    check('accounts_balance_non_negative', sql`${t.balance} >= 0`),
  ],
);

/** Immutable double-entry ledger. A null `from` is a mint, a null `to` is a burn. */
export const transactions = pgTable(
  'transactions',
  {
    id: id(),
    type: text('type').notNull(),
    fromAccountId: big('from_account_id'),
    toAccountId: big('to_account_id'),
    amount: money('amount').notNull(),
    userId: text('user_id'),
    counterpartyId: text('counterparty_id'),
    guildId: text('guild_id'),
    actorId: text('actor_id'),
    operationId: text('operation_id'),
    meta: jsonb('meta').notNull().default({}),
    createdAt: createdAt(),
    reversedById: big('reversed_by_id'),
  },
  (t) => [
    index('tx_from_idx').on(t.fromAccountId, t.createdAt),
    index('tx_to_idx').on(t.toAccountId, t.createdAt),
    index('tx_user_idx').on(t.userId, t.createdAt),
    index('tx_counterparty_idx').on(t.counterpartyId, t.createdAt),
    index('tx_type_idx').on(t.type, t.createdAt),
    index('tx_created_idx').on(t.createdAt),
    index('tx_operation_idx').on(t.operationId),
  ],
);

/** Idempotency registry: one row per logical operation (e.g. an interaction). */
export const operations = pgTable('operations', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  userId: text('user_id'),
  result: jsonb('result'),
  createdAt: createdAt(),
});

/** Single-row table with the central bank's view of the economy. */
export const monetaryState = pgTable('monetary_state', {
  id: integer('id').primaryKey().default(1),
  genesisSupply: money('genesis_supply').notNull(),
  totalSupply: money('total_supply').notNull(),
  referenceSupply: money('reference_supply').notNull(),
  cpi: doublePrecision('cpi').notNull().default(100),
  wageIndex: doublePrecision('wage_index').notNull().default(100),
  policyRate: doublePrecision('policy_rate').notNull().default(0.2),
  confidence: doublePrecision('confidence').notNull().default(75),
  phase: text('phase').notNull().default('stable'),
  demandShort: doublePrecision('demand_short'),
  demandLong: doublePrecision('demand_long'),
  baselineUsers: integer('baseline_users').notNull().default(0),
  /** Smoothed money held by players (wallets + banks + term deposits), nominal. */
  moneyEma: doublePrecision('money_ema'),
  /** Smoothed 7-day active players. */
  activeEma: doublePrecision('active_ema'),
  /** Real (CPI 100) money one active player is expected to hold; calibrated once. */
  perCapitaMoney: doublePrecision('per_capita_money'),
  lastTickAt: ts('last_tick_at'),
  updatedAt: updatedAt(),
});

export const supplyEvents = pgTable(
  'supply_events',
  {
    id: id(),
    kind: text('kind').notNull(),
    amount: money('amount').notNull(),
    reason: text('reason'),
    actorId: text('actor_id'),
    supplyBefore: money('supply_before').notNull(),
    supplyAfter: money('supply_after').notNull(),
    cpiBefore: doublePrecision('cpi_before'),
    cpiAfter: doublePrecision('cpi_after'),
    meta: jsonb('meta').notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index('supply_events_created_idx').on(t.createdAt)],
);

export const monetaryProposals = pgTable(
  'monetary_proposals',
  {
    id: id(),
    kind: text('kind').notNull(),
    amount: money('amount').notNull(),
    reason: text('reason'),
    status: text('status').notNull().default('pending'),
    meta: jsonb('meta').notNull().default({}),
    createdAt: createdAt(),
    decidedBy: text('decided_by'),
    decidedAt: ts('decided_at'),
  },
  (t) => [index('monetary_proposals_status_idx').on(t.status, t.createdAt)],
);

export const economySnapshots = pgTable(
  'economy_snapshots',
  {
    id: id(),
    takenAt: ts('taken_at').notNull().defaultNow(),
    totalSupply: money('total_supply').notNull(),
    circulating: money('circulating').notNull(),
    treasury: money('treasury').notNull(),
    cpi: doublePrecision('cpi').notNull(),
    inflation7d: doublePrecision('inflation_7d').notNull().default(0),
    policyRate: doublePrecision('policy_rate').notNull(),
    confidence: doublePrecision('confidence').notNull(),
    gdp: big('gdp').notNull().default(0),
    nominalSpend: money('nominal_spend').notNull().default(zero),
    velocity: doublePrecision('velocity').notNull().default(0),
    gini: doublePrecision('gini').notNull().default(0),
    activeUsers24h: integer('active_users_24h').notNull().default(0),
    activeUsers7d: integer('active_users_7d').notNull().default(0),
    totalUsers: integer('total_users').notNull().default(0),
    guilds: integer('guilds').notNull().default(0),
    txCount24h: integer('tx_count_24h').notNull().default(0),
    phase: text('phase').notNull(),
    goldPrice: doublePrecision('gold_price'),
    meta: jsonb('meta').notNull().default({}),
  },
  (t) => [index('economy_snapshots_taken_idx').on(t.takenAt)],
);

/**
 * Economic activity (spending, real output) per sector and hour. Append-only:
 * every action inserts its own row and readers SUM over a bucket range, so no
 * transaction ever waits on a shared aggregate row (an upsert here used to
 * deadlock against ledger updates of the treasury).
 */
export const econActivity = pgTable(
  'econ_activity',
  {
    id: id(),
    bucket: ts('bucket').notNull(),
    sector: text('sector').notNull(),
    spend: money('spend').notNull().default(zero),
    output: big('output').notNull().default(0),
    count: integer('count').notNull().default(0),
  },
  (t) => [index('econ_activity_bucket_idx').on(t.bucket, t.sector)],
);

/** Admin-tunable runtime configuration (tax rates, multipliers, feature flags…). */
export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: updatedAt(),
  updatedBy: text('updated_by'),
});

/** Gameplay world state that is not admin configuration (gold reserves, rotations…). */
export const worldState = pgTable('world_state', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: updatedAt(),
});
