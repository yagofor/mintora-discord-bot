import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { big, createdAt, id, money, ts, updatedAt, zero } from './_helpers.js';

/* ───────────────────────────── Items ───────────────────────────── */

export const items = pgTable(
  'items',
  {
    key: text('key').primaryKey(),
    category: text('category').notNull(),
    rarity: text('rarity').notNull().default('common'),
    emoji: text('emoji').notNull().default('📦'),
    basePrice: money('base_price'),
    sellValue: money('sell_value'),
    stackable: boolean('stackable').notNull().default(true),
    tradeable: boolean('tradeable').notNull().default(true),
    inShop: boolean('in_shop').notNull().default(false),
    levelReq: integer('level_req').notNull().default(1),
    maxSupply: integer('max_supply'),
    issued: integer('issued').notNull().default(0),
    data: jsonb('data').notNull().default({}),
    names: jsonb('names').notNull().default({}),
    descriptions: jsonb('descriptions').notNull().default({}),
    enabled: boolean('enabled').notNull().default(true),
    custom: boolean('custom').notNull().default(false),
    customized: boolean('customized').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('items_category_idx').on(t.category)],
);

export const inventory = pgTable(
  'inventory',
  {
    id: id(),
    userId: text('user_id').notNull(),
    itemKey: text('item_key').notNull(),
    quantity: integer('quantity').notNull().default(1),
    instance: boolean('instance').notNull().default(false),
    durability: integer('durability'),
    serial: integer('serial'),
    meta: jsonb('meta').notNull().default({}),
    acquiredAt: ts('acquired_at').notNull().defaultNow(),
  },
  (t) => [
    index('inventory_user_idx').on(t.userId),
    index('inventory_item_idx').on(t.itemKey),
    uniqueIndex('inventory_stack_uq').on(t.userId, t.itemKey).where(sql`instance = false`),
    check('inventory_quantity_positive', sql`${t.quantity} > 0`),
  ],
);

/* ───────────────────────────── Jobs & production ───────────────────────────── */

export const userJobs = pgTable(
  'user_jobs',
  {
    userId: text('user_id').notNull(),
    jobKey: text('job_key').notNull(),
    rank: integer('rank').notNull().default(0),
    xp: integer('xp').notNull().default(0),
    shifts: integer('shifts').notNull().default(0),
    totalEarned: money('total_earned').notNull().default(zero),
    lastShiftAt: ts('last_shift_at'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.jobKey] })],
);

export const marketState = pgTable('market_state', {
  itemKey: text('item_key').primaryKey(),
  pressure: doublePrecision('pressure').notNull().default(0),
  stock: integer('stock').notNull().default(0),
  lastPrice: doublePrecision('last_price'),
  soldTotal: big('sold_total').notNull().default(0),
  boughtTotal: big('bought_total').notNull().default(0),
  updatedAt: updatedAt(),
});

export const marketHistory = pgTable(
  'market_history',
  {
    itemKey: text('item_key').notNull(),
    bucket: ts('bucket').notNull(),
    price: doublePrecision('price').notNull(),
    volume: integer('volume').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.itemKey, t.bucket] })],
);

export const contracts = pgTable(
  'contracts',
  {
    id: id(),
    itemKey: text('item_key').notNull(),
    targetQty: integer('target_qty').notNull(),
    deliveredQty: integer('delivered_qty').notNull().default(0),
    rewardPool: money('reward_pool').notNull(),
    startsAt: ts('starts_at').notNull().defaultNow(),
    endsAt: ts('ends_at').notNull(),
    status: text('status').notNull().default('active'),
    buff: jsonb('buff').notNull().default({}),
    channelId: text('channel_id'),
    messageId: text('message_id'),
    createdAt: createdAt(),
  },
  (t) => [index('contracts_status_idx').on(t.status, t.endsAt)],
);

export const contractContributions = pgTable(
  'contract_contributions',
  {
    contractId: big('contract_id').notNull(),
    userId: text('user_id').notNull(),
    qty: integer('qty').notNull().default(0),
    paid: money('paid').notNull().default(zero),
  },
  (t) => [primaryKey({ columns: [t.contractId, t.userId] })],
);

/* ───────────────────────────── Stock market ───────────────────────────── */

export const companies = pgTable('companies', {
  ticker: text('ticker').primaryKey(),
  kind: text('kind').notNull().default('stock'),
  sector: text('sector').notNull(),
  name: text('name').notNull(),
  emoji: text('emoji').notNull().default('🏢'),
  totalShares: big('total_shares').notNull(),
  floatShares: big('float_shares').notNull(),
  price: doublePrecision('price').notNull(),
  prevClose: doublePrecision('prev_close').notNull(),
  dayOpen: doublePrecision('day_open').notNull(),
  fundamental: doublePrecision('fundamental').notNull(),
  sentiment: doublePrecision('sentiment').notNull().default(1),
  volatility: doublePrecision('volatility').notNull(),
  dividendYield: doublePrecision('dividend_yield').notNull().default(0),
  listed: boolean('listed').notNull().default(true),
  haltedUntil: ts('halted_until'),
  ipo: jsonb('ipo'),
  meta: jsonb('meta').notNull().default({}),
  updatedAt: updatedAt(),
});

export const stockHoldings = pgTable(
  'stock_holdings',
  {
    userId: text('user_id').notNull(),
    ticker: text('ticker').notNull(),
    shares: big('shares').notNull().default(0),
    avgCost: doublePrecision('avg_cost').notNull().default(0),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.ticker] }), index('stock_holdings_ticker_idx').on(t.ticker)],
);

export const stockOrders = pgTable(
  'stock_orders',
  {
    id: id(),
    userId: text('user_id').notNull(),
    ticker: text('ticker').notNull(),
    side: text('side').notNull(),
    type: text('type').notNull(),
    shares: big('shares').notNull(),
    triggerPrice: doublePrecision('trigger_price').notNull(),
    escrow: money('escrow').notNull().default(zero),
    status: text('status').notNull().default('open'),
    createdAt: createdAt(),
    expiresAt: ts('expires_at').notNull(),
    filledAt: ts('filled_at'),
    filledPrice: doublePrecision('filled_price'),
  },
  (t) => [index('stock_orders_open_idx').on(t.status, t.ticker), index('stock_orders_user_idx').on(t.userId)],
);

export const stockTrades = pgTable(
  'stock_trades',
  {
    id: id(),
    userId: text('user_id').notNull(),
    ticker: text('ticker').notNull(),
    side: text('side').notNull(),
    shares: big('shares').notNull(),
    price: doublePrecision('price').notNull(),
    gross: money('gross').notNull(),
    fee: money('fee').notNull().default(zero),
    tax: money('tax').notNull().default(zero),
    profit: money('profit'),
    createdAt: createdAt(),
  },
  (t) => [
    index('stock_trades_user_idx').on(t.userId, t.createdAt),
    index('stock_trades_ticker_idx').on(t.ticker, t.createdAt),
  ],
);

export const stockCandles = pgTable(
  'stock_candles',
  {
    ticker: text('ticker').notNull(),
    bucket: ts('bucket').notNull(),
    open: doublePrecision('open').notNull(),
    high: doublePrecision('high').notNull(),
    low: doublePrecision('low').notNull(),
    close: doublePrecision('close').notNull(),
    volume: big('volume').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.ticker, t.bucket] })],
);

export const ipoSubscriptions = pgTable(
  'ipo_subscriptions',
  {
    ticker: text('ticker').notNull(),
    userId: text('user_id').notNull(),
    amount: money('amount').notNull(),
    allocated: big('allocated').notNull().default(0),
    refunded: money('refunded').notNull().default(zero),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.ticker, t.userId] })],
);

export const news = pgTable(
  'news',
  {
    id: id(),
    kind: text('kind').notNull(),
    sector: text('sector'),
    ticker: text('ticker'),
    impact: doublePrecision('impact').notNull().default(0),
    headlineKey: text('headline_key').notNull(),
    params: jsonb('params').notNull().default({}),
    /** 1 = minor, 2 = notable, 3 = major (front page). */
    importance: integer('importance').notNull().default(1),
    /** Figures captured when the event happened (before/after values, tickers…) for the article. */
    data: jsonb('data').notNull().default({}),
    createdAt: createdAt(),
    expiresAt: ts('expires_at'),
    posted: boolean('posted').notNull().default(false),
  },
  (t) => [index('news_created_idx').on(t.createdAt), index('news_posted_idx').on(t.posted)],
);

/* ───────────────────────────── Banking ───────────────────────────── */

export const deposits = pgTable(
  'deposits',
  {
    id: id(),
    userId: text('user_id').notNull(),
    principal: money('principal').notNull(),
    rate: doublePrecision('rate').notNull(),
    termDays: integer('term_days').notNull(),
    startsAt: ts('starts_at').notNull().defaultNow(),
    maturesAt: ts('matures_at').notNull(),
    status: text('status').notNull().default('active'),
    payout: money('payout'),
    closedAt: ts('closed_at'),
  },
  (t) => [index('deposits_user_idx').on(t.userId), index('deposits_status_idx').on(t.status, t.maturesAt)],
);

export const loans = pgTable(
  'loans',
  {
    id: id(),
    userId: text('user_id').notNull(),
    principal: money('principal').notNull(),
    outstanding: money('outstanding').notNull(),
    interestPaid: money('interest_paid').notNull().default(zero),
    rate: doublePrecision('rate').notNull(),
    termDays: integer('term_days').notNull(),
    takenAt: ts('taken_at').notNull().defaultNow(),
    dueAt: ts('due_at').notNull(),
    status: text('status').notNull().default('active'),
    lastAccrualAt: ts('last_accrual_at').notNull().defaultNow(),
    closedAt: ts('closed_at'),
    meta: jsonb('meta').notNull().default({}),
  },
  (t) => [index('loans_user_idx').on(t.userId, t.status), index('loans_status_idx').on(t.status, t.dueAt)],
);

export const insurancePolicies = pgTable(
  'insurance_policies',
  {
    id: id(),
    userId: text('user_id').notNull(),
    type: text('type').notNull(),
    coverage: doublePrecision('coverage').notNull(),
    premium: money('premium').notNull(),
    startsAt: ts('starts_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
    status: text('status').notNull().default('active'),
    claims: integer('claims').notNull().default(0),
    claimedTotal: money('claimed_total').notNull().default(zero),
  },
  (t) => [index('insurance_user_idx').on(t.userId, t.type, t.status)],
);

/* ───────────────────────────── Casino ───────────────────────────── */

export const casinoRounds = pgTable(
  'casino_rounds',
  {
    id: id(),
    userId: text('user_id').notNull(),
    game: text('game').notNull(),
    bet: money('bet').notNull(),
    payout: money('payout').notNull().default(zero),
    multiplier: doublePrecision('multiplier').notNull().default(0),
    result: jsonb('result').notNull().default({}),
    serverSeedHash: text('server_seed_hash'),
    clientSeed: text('client_seed'),
    nonce: integer('nonce'),
    guildId: text('guild_id'),
    createdAt: createdAt(),
  },
  (t) => [
    index('casino_rounds_user_idx').on(t.userId, t.createdAt),
    index('casino_rounds_game_idx').on(t.game, t.createdAt),
  ],
);

export const fairSeeds = pgTable('fair_seeds', {
  userId: text('user_id').primaryKey(),
  serverSeed: text('server_seed').notNull(),
  serverSeedHash: text('server_seed_hash').notNull(),
  clientSeed: text('client_seed').notNull(),
  nonce: integer('nonce').notNull().default(0),
  previousServerSeed: text('previous_server_seed'),
  previousServerSeedHash: text('previous_server_seed_hash'),
  previousClientSeed: text('previous_client_seed'),
  previousNonce: integer('previous_nonce'),
  rotatedAt: ts('rotated_at').notNull().defaultNow(),
});

export const lotteries = pgTable(
  'lotteries',
  {
    id: id(),
    drawAt: ts('draw_at').notNull(),
    ticketPrice: money('ticket_price').notNull(),
    status: text('status').notNull().default('open'),
    totalTickets: integer('total_tickets').notNull().default(0),
    winnerId: text('winner_id'),
    winningTicket: integer('winning_ticket'),
    prize: money('prize'),
    createdAt: createdAt(),
    drawnAt: ts('drawn_at'),
  },
  (t) => [index('lotteries_status_idx').on(t.status, t.drawAt)],
);

export const lotteryTickets = pgTable(
  'lottery_tickets',
  {
    lotteryId: big('lottery_id').notNull(),
    userId: text('user_id').notNull(),
    tickets: integer('tickets').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.lotteryId, t.userId] })],
);

/* ───────────────────────────── Progression ───────────────────────────── */

export const userStats = pgTable(
  'user_stats',
  {
    userId: text('user_id').notNull(),
    stat: text('stat').notNull(),
    value: big('value').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.stat] }), index('user_stats_stat_idx').on(t.stat, t.value)],
);

export const userQuests = pgTable(
  'user_quests',
  {
    id: id(),
    userId: text('user_id').notNull(),
    questKey: text('quest_key').notNull(),
    period: text('period').notNull(),
    periodKey: text('period_key').notNull(),
    progress: integer('progress').notNull().default(0),
    target: integer('target').notNull(),
    reward: jsonb('reward').notNull().default({}),
    completedAt: ts('completed_at'),
    claimedAt: ts('claimed_at'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('user_quests_uq').on(t.userId, t.questKey, t.periodKey),
    index('user_quests_user_idx').on(t.userId, t.periodKey),
  ],
);

export const userAchievements = pgTable(
  'user_achievements',
  {
    userId: text('user_id').notNull(),
    achievementKey: text('achievement_key').notNull(),
    tier: integer('tier').notNull().default(0),
    /** Highest tier whose reward was paid out. */
    claimedTier: integer('claimed_tier').notNull().default(0),
    unlockedAt: ts('unlocked_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.achievementKey] })],
);

export const seasons = pgTable('seasons', {
  id: serial('id').primaryKey(),
  number: integer('number').notNull(),
  theme: text('theme').notNull().default('classic'),
  startsAt: ts('starts_at').notNull(),
  endsAt: ts('ends_at').notNull(),
  status: text('status').notNull().default('active'),
  results: jsonb('results'),
});

export const seasonProgress = pgTable(
  'season_progress',
  {
    seasonId: integer('season_id').notNull(),
    userId: text('user_id').notNull(),
    xp: big('xp').notNull().default(0),
    premium: boolean('premium').notNull().default(false),
    claimedFree: jsonb('claimed_free').notNull().default([]),
    claimedPremium: jsonb('claimed_premium').notNull().default([]),
  },
  (t) => [
    primaryKey({ columns: [t.seasonId, t.userId] }),
    index('season_progress_xp_idx').on(t.seasonId, t.xp),
  ],
);

export const cooldowns = pgTable(
  'cooldowns',
  {
    userId: text('user_id').notNull(),
    key: text('key').notNull(),
    expiresAt: ts('expires_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
);

/** Server-side state of multi-step interactions (games, mini-games, trades, confirmations). */
export const interactiveSessions = pgTable(
  'interactive_sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    kind: text('kind').notNull(),
    state: jsonb('state').notNull().default({}),
    escrow: money('escrow').notNull().default(zero),
    guildId: text('guild_id'),
    channelId: text('channel_id'),
    messageId: text('message_id'),
    status: text('status').notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    expiresAt: ts('expires_at').notNull(),
  },
  (t) => [
    index('sessions_status_idx').on(t.status, t.expiresAt),
    index('sessions_user_idx').on(t.userId, t.kind, t.status),
  ],
);

export const reminders = pgTable(
  'reminders',
  {
    id: id(),
    userId: text('user_id').notNull(),
    kind: text('kind').notNull(),
    dueAt: ts('due_at').notNull(),
    sent: boolean('sent').notNull().default(false),
    meta: jsonb('meta').notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    index('reminders_due_idx').on(t.sent, t.dueAt),
    uniqueIndex('reminders_pending_uq').on(t.userId, t.kind).where(sql`sent = false`),
  ],
);

/* ───────────────────────────── Assets ───────────────────────────── */

export const userBusinesses = pgTable(
  'user_businesses',
  {
    id: id(),
    userId: text('user_id').notNull(),
    businessKey: text('business_key').notNull(),
    level: integer('level').notNull().default(1),
    upgrades: jsonb('upgrades').notNull().default({}),
    lastCollectedAt: ts('last_collected_at').notNull().defaultNow(),
    totalEarned: money('total_earned').notNull().default(zero),
    createdAt: createdAt(),
  },
  (t) => [index('user_businesses_user_idx').on(t.userId)],
);

export const propertySupply = pgTable('property_supply', {
  propertyKey: text('property_key').primaryKey(),
  issued: integer('issued').notNull().default(0),
});

export const userProperties = pgTable(
  'user_properties',
  {
    id: id(),
    userId: text('user_id').notNull(),
    propertyKey: text('property_key').notNull(),
    serial: integer('serial').notNull(),
    purchasePrice: money('purchase_price').notNull(),
    lastRentAt: ts('last_rent_at').notNull().defaultNow(),
    acquiredAt: ts('acquired_at').notNull().defaultNow(),
  },
  (t) => [index('user_properties_user_idx').on(t.userId)],
);

export const userPets = pgTable(
  'user_pets',
  {
    id: id(),
    userId: text('user_id').notNull(),
    petKey: text('pet_key').notNull(),
    name: text('name').notNull(),
    level: integer('level').notNull().default(1),
    xp: integer('xp').notNull().default(0),
    hunger: integer('hunger').notNull().default(100),
    happiness: integer('happiness').notNull().default(100),
    lastFedAt: ts('last_fed_at').notNull().defaultNow(),
    active: boolean('active').notNull().default(false),
    adoptedAt: ts('adopted_at').notNull().defaultNow(),
  },
  (t) => [index('user_pets_user_idx').on(t.userId)],
);

export const auctionListings = pgTable(
  'auction_listings',
  {
    id: id(),
    sellerId: text('seller_id').notNull(),
    itemKey: text('item_key').notNull(),
    quantity: integer('quantity').notNull(),
    instanceData: jsonb('instance_data'),
    price: money('price').notNull(),
    fee: money('fee').notNull().default(zero),
    status: text('status').notNull().default('active'),
    buyerId: text('buyer_id'),
    createdAt: createdAt(),
    expiresAt: ts('expires_at').notNull(),
    closedAt: ts('closed_at'),
  },
  (t) => [
    index('auction_status_idx').on(t.status, t.itemKey),
    index('auction_seller_idx').on(t.sellerId),
    index('auction_expires_idx').on(t.status, t.expiresAt),
  ],
);

export const shopDeals = pgTable(
  'shop_deals',
  {
    id: id(),
    kind: text('kind').notNull().default('daily'),
    itemKey: text('item_key').notNull(),
    discount: doublePrecision('discount').notNull().default(0),
    markup: doublePrecision('markup').notNull().default(1),
    stock: integer('stock').notNull(),
    sold: integer('sold').notNull().default(0),
    perUser: integer('per_user').notNull().default(3),
    startsAt: ts('starts_at').notNull().defaultNow(),
    endsAt: ts('ends_at').notNull(),
  },
  (t) => [index('shop_deals_active_idx').on(t.kind, t.endsAt)],
);

export const referrals = pgTable(
  'referrals',
  {
    referredId: text('referred_id').primaryKey(),
    referrerId: text('referrer_id').notNull(),
    createdAt: createdAt(),
    rewardedAt: ts('rewarded_at'),
  },
  (t) => [index('referrals_referrer_idx').on(t.referrerId)],
);
