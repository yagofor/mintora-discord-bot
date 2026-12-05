import { guildBlacklist, guildConfigs, guildUsers } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { audit } from '../audit/index.js';
import { getDb } from '../db.js';

/**
 * Per-guild configuration (language, disabled modules, announcement channel)
 * and the guild ↔ user membership used by server leaderboards — collected
 * from interactions, so no privileged member intent is required.
 */

const cache = new Map();
const blacklistCache = new Map();
const TTL = 60_000;

export const GUILD_MODULES = Object.freeze(['casino', 'crime', 'stocks', 'market', 'leaderboard', 'pvp']);

export async function getGuildConfig(guildId, db = getDb()) {
  if (!guildId) return null;
  const hit = cache.get(guildId);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const [row] = await db.select().from(guildConfigs).where(eq(guildConfigs.guildId, guildId));
  cache.set(guildId, { at: Date.now(), value: row ?? null });
  return row ?? null;
}

export async function upsertGuild(guild, db = getDb()) {
  const values = {
    guildId: guild.id,
    name: guild.name ?? null,
    icon: guild.icon ?? null,
    memberCount: guild.memberCount ?? null,
    ownerId: guild.ownerId ?? null,
    active: true,
    leftAt: null,
  };
  const [row] = await db
    .insert(guildConfigs)
    .values(values)
    .onConflictDoUpdate({
      target: guildConfigs.guildId,
      set: {
        name: values.name,
        icon: values.icon,
        memberCount: values.memberCount,
        ownerId: values.ownerId,
        active: true,
        leftAt: null,
        updatedAt: new Date(),
      },
    })
    .returning();
  cache.set(guild.id, { at: Date.now(), value: row });
  return row;
}

export async function markGuildLeft(guildId, db = getDb()) {
  await db
    .update(guildConfigs)
    .set({ active: false, leftAt: new Date() })
    .where(eq(guildConfigs.guildId, guildId));
  cache.delete(guildId);
}

export async function updateGuildConfig(guildId, patch, { actorId, source = 'bot' } = {}, db = getDb()) {
  const before = await getGuildConfig(guildId, db);
  const [row] = await db
    .insert(guildConfigs)
    .values({ guildId, ...patch })
    .onConflictDoUpdate({ target: guildConfigs.guildId, set: { ...patch, updatedAt: new Date() } })
    .returning();
  cache.set(guildId, { at: Date.now(), value: row });
  await audit(db, {
    actorId,
    action: 'guild.config',
    targetType: 'guild',
    targetId: guildId,
    before,
    after: patch,
    source,
  });
  return row;
}

export function isModuleDisabled(config, module) {
  return Boolean(config?.disabledModules?.includes(module));
}

/* ───────────────────────────── Membership tracking ───────────────────────────── */

const pending = new Map();
let flushTimer;

/** Buffers "user used the bot in this guild" — flushed in batches. */
export function trackGuildUser(guildId, userId) {
  if (!guildId || !userId) return;
  const key = `${guildId}:${userId}`;
  pending.set(key, (pending.get(key) ?? 0) + 1);
}

export async function flushGuildUsers(db = getDb()) {
  if (!pending.size) return 0;
  const batch = [...pending.entries()];
  pending.clear();
  const values = batch.map(([key, count]) => {
    const [guildId, userId] = key.split(':');
    return { guildId, userId, commands: count };
  });
  for (let i = 0; i < values.length; i += 500) {
    await db
      .insert(guildUsers)
      .values(values.slice(i, i + 500))
      .onConflictDoUpdate({
        target: [guildUsers.guildId, guildUsers.userId],
        set: { lastSeenAt: new Date(), commands: sql`${guildUsers.commands} + excluded.commands` },
      });
  }
  return values.length;
}

export function startGuildUserFlusher(intervalMs = 10_000) {
  if (flushTimer) return;
  flushTimer = setInterval(() => flushGuildUsers().catch(() => {}), intervalMs);
  flushTimer.unref?.();
}

/* ───────────────────────────── Blacklist ───────────────────────────── */

export async function isGuildBlacklisted(guildId, db = getDb()) {
  if (!guildId) return null;
  const hit = blacklistCache.get(guildId);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const [row] = await db.select().from(guildBlacklist).where(eq(guildBlacklist.guildId, guildId));
  blacklistCache.set(guildId, { at: Date.now(), value: row ?? null });
  return row ?? null;
}

export async function blacklistGuild({ guildId, reason, moderatorId, source = 'bot' }, db = getDb()) {
  await db
    .insert(guildBlacklist)
    .values({ guildId, reason, moderatorId })
    .onConflictDoUpdate({ target: guildBlacklist.guildId, set: { reason, moderatorId } });
  blacklistCache.delete(guildId);
  await audit(db, {
    actorId: moderatorId,
    action: 'guild.blacklist',
    targetType: 'guild',
    targetId: guildId,
    reason,
    source,
  });
}

export async function unblacklistGuild({ guildId, moderatorId, source = 'bot' }, db = getDb()) {
  await db.delete(guildBlacklist).where(eq(guildBlacklist.guildId, guildId));
  blacklistCache.delete(guildId);
  await audit(db, {
    actorId: moderatorId,
    action: 'guild.unblacklist',
    targetType: 'guild',
    targetId: guildId,
    source,
  });
}

export const clearGuildCaches = () => {
  cache.clear();
  blacklistCache.clear();
};
