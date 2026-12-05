import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
} from 'drizzle-orm/pg-core';
import { big, createdAt, id, ts, updatedAt } from './_helpers.js';

/* ───────────────────────────── Support server ───────────────────────────── */

export const giveaways = pgTable(
  'giveaways',
  {
    id: id(),
    guildId: text('guild_id').notNull(),
    channelId: text('channel_id').notNull(),
    messageId: text('message_id'),
    title: text('title').notNull(),
    prize: jsonb('prize').notNull(),
    winnersCount: integer('winners_count').notNull().default(1),
    requirements: jsonb('requirements').notNull().default({}),
    startsAt: ts('starts_at').notNull().defaultNow(),
    endsAt: ts('ends_at').notNull(),
    status: text('status').notNull().default('running'),
    auto: boolean('auto').notNull().default(false),
    hostId: text('host_id'),
    winners: jsonb('winners').notNull().default([]),
    entriesCount: integer('entries_count').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index('giveaways_status_idx').on(t.status, t.endsAt)],
);

export const giveawayEntries = pgTable(
  'giveaway_entries',
  {
    giveawayId: big('giveaway_id').notNull(),
    userId: text('user_id').notNull(),
    weight: integer('weight').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.giveawayId, t.userId] })],
);

export const liveEvents = pgTable(
  'live_events',
  {
    id: id(),
    type: text('type').notNull(),
    guildId: text('guild_id').notNull(),
    channelId: text('channel_id'),
    messageId: text('message_id'),
    state: jsonb('state').notNull().default({}),
    status: text('status').notNull().default('scheduled'),
    auto: boolean('auto').notNull().default(true),
    startsAt: ts('starts_at').notNull(),
    endsAt: ts('ends_at').notNull(),
    results: jsonb('results'),
    createdAt: createdAt(),
  },
  (t) => [index('live_events_status_idx').on(t.status, t.startsAt)],
);

export const eventParticipants = pgTable(
  'event_participants',
  {
    eventId: big('event_id').notNull(),
    userId: text('user_id').notNull(),
    score: big('score').notNull().default(0),
    data: jsonb('data').notNull().default({}),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.userId] })],
);

/** Time-boxed global modifiers (double XP, happy hour, gold rush, contract bonus…). */
export const globalEffects = pgTable(
  'global_effects',
  {
    id: id(),
    kind: text('kind').notNull(),
    multiplier: doublePrecision('multiplier').notNull().default(1),
    startsAt: ts('starts_at').notNull().defaultNow(),
    endsAt: ts('ends_at').notNull(),
    source: text('source'),
    meta: jsonb('meta').notNull().default({}),
  },
  (t) => [index('global_effects_ends_idx').on(t.endsAt)],
);

export const tickets = pgTable(
  'tickets',
  {
    id: id(),
    guildId: text('guild_id').notNull(),
    channelId: text('channel_id'),
    userId: text('user_id').notNull(),
    category: text('category').notNull(),
    subject: text('subject'),
    status: text('status').notNull().default('open'),
    claimedBy: text('claimed_by'),
    closedBy: text('closed_by'),
    closeReason: text('close_reason'),
    rating: integer('rating'),
    createdAt: createdAt(),
    closedAt: ts('closed_at'),
    lastActivityAt: ts('last_activity_at').notNull().defaultNow(),
  },
  (t) => [index('tickets_status_idx').on(t.status), index('tickets_user_idx').on(t.userId)],
);

/* ───────────────────────────── Moderation ───────────────────────────── */

export const bans = pgTable(
  'bans',
  {
    id: id(),
    userId: text('user_id').notNull(),
    reason: text('reason').notNull(),
    evidence: text('evidence'),
    moderatorId: text('moderator_id'),
    source: text('source').notNull().default('bot'),
    createdAt: createdAt(),
    expiresAt: ts('expires_at'),
    active: boolean('active').notNull().default(true),
    liftedAt: ts('lifted_at'),
    liftedBy: text('lifted_by'),
    liftReason: text('lift_reason'),
    dmDelivered: boolean('dm_delivered'),
    appealable: boolean('appealable').notNull().default(true),
  },
  (t) => [index('bans_user_idx').on(t.userId, t.active), index('bans_active_idx').on(t.active, t.expiresAt)],
);

export const banAppeals = pgTable(
  'ban_appeals',
  {
    id: id(),
    banId: big('ban_id').notNull(),
    userId: text('user_id').notNull(),
    text: text('text').notNull(),
    status: text('status').notNull().default('pending'),
    reviewedBy: text('reviewed_by'),
    reviewedAt: ts('reviewed_at'),
    response: text('response'),
    createdAt: createdAt(),
  },
  (t) => [
    index('ban_appeals_status_idx').on(t.status, t.createdAt),
    index('ban_appeals_ban_idx').on(t.banId),
  ],
);

export const guildBlacklist = pgTable('guild_blacklist', {
  guildId: text('guild_id').primaryKey(),
  reason: text('reason').notNull(),
  moderatorId: text('moderator_id'),
  createdAt: createdAt(),
});

export const securityFlags = pgTable(
  'security_flags',
  {
    id: id(),
    userId: text('user_id').notNull(),
    kind: text('kind').notNull(),
    severity: integer('severity').notNull().default(1),
    details: jsonb('details').notNull().default({}),
    status: text('status').notNull().default('open'),
    reviewedBy: text('reviewed_by'),
    createdAt: createdAt(),
  },
  (t) => [
    index('security_flags_status_idx').on(t.status, t.createdAt),
    index('security_flags_user_idx').on(t.userId),
  ],
);

/* ───────────────────────────── Guilds, staff & logs ───────────────────────────── */

export const guildConfigs = pgTable('guild_configs', {
  guildId: text('guild_id').primaryKey(),
  name: text('name'),
  icon: text('icon'),
  locale: text('locale'),
  disabledModules: jsonb('disabled_modules').notNull().default([]),
  announceChannelId: text('announce_channel_id'),
  leaderboardPublic: boolean('leaderboard_public').notNull().default(true),
  memberCount: integer('member_count'),
  ownerId: text('owner_id'),
  active: boolean('active').notNull().default(true),
  joinedAt: ts('joined_at').notNull().defaultNow(),
  leftAt: ts('left_at'),
  updatedAt: updatedAt(),
});

export const guildUsers = pgTable(
  'guild_users',
  {
    guildId: text('guild_id').notNull(),
    userId: text('user_id').notNull(),
    firstSeenAt: ts('first_seen_at').notNull().defaultNow(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    commands: integer('commands').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.userId] }), index('guild_users_user_idx').on(t.userId)],
);

export const staff = pgTable('staff', {
  userId: text('user_id').primaryKey(),
  role: text('role').notNull(),
  permissions: jsonb('permissions').notNull().default([]),
  note: text('note'),
  addedBy: text('added_by'),
  createdAt: createdAt(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    actorId: text('actor_id'),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    before: jsonb('before'),
    after: jsonb('after'),
    reason: text('reason'),
    source: text('source').notNull().default('bot'),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_logs_created_idx').on(t.createdAt),
    index('audit_logs_actor_idx').on(t.actorId),
    index('audit_logs_target_idx').on(t.targetType, t.targetId),
  ],
);

export const commandLogs = pgTable(
  'command_logs',
  {
    id: id(),
    userId: text('user_id').notNull(),
    guildId: text('guild_id'),
    command: text('command').notNull(),
    options: jsonb('options').notNull().default({}),
    success: boolean('success').notNull().default(true),
    error: text('error'),
    latencyMs: integer('latency_ms'),
    shardId: integer('shard_id'),
    createdAt: createdAt(),
  },
  (t) => [
    index('command_logs_created_idx').on(t.createdAt),
    index('command_logs_user_idx').on(t.userId, t.createdAt),
    index('command_logs_command_idx').on(t.command, t.createdAt),
  ],
);

export const errorLogs = pgTable(
  'error_logs',
  {
    id: id(),
    source: text('source').notNull(),
    reference: text('reference'),
    message: text('message').notNull(),
    stack: text('stack'),
    context: jsonb('context').notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index('error_logs_created_idx').on(t.createdAt)],
);

export const leaderboardCache = pgTable('leaderboard_cache', {
  board: text('board').primaryKey(),
  data: jsonb('data').notNull(),
  updatedAt: updatedAt(),
});

export const shardStatus = pgTable('shard_status', {
  shardId: integer('shard_id').primaryKey(),
  status: text('status').notNull(),
  guilds: integer('guilds').notNull().default(0),
  users: integer('users').notNull().default(0),
  ping: integer('ping').notNull().default(0),
  memoryMb: integer('memory_mb').notNull().default(0),
  startedAt: ts('started_at'),
  updatedAt: updatedAt(),
});

export const jobRuns = pgTable('job_runs', {
  name: text('name').primaryKey(),
  lastRunAt: ts('last_run_at'),
  lastDurationMs: integer('last_duration_ms'),
  lastError: text('last_error'),
  runs: integer('runs').notNull().default(0),
  failures: integer('failures').notNull().default(0),
});
