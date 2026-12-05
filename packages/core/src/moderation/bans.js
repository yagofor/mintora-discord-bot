import { brand } from '@mintora/config';
import { banAppeals, bans, CHANNELS, notify as pgNotify } from '@mintora/db';
import { and, desc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import { audit } from '../audit/index.js';
import { getDb } from '../db.js';
import { AppError, PermissionError, ValidationError } from '../errors.js';
import { notify } from '../ports/notifier.js';
import { setting } from '../settings/index.js';
import { getStaff, isOwner } from '../staff/index.js';
import { getUser, userLocale } from '../users/index.js';

/**
 * Global bot bans. A banned user cannot use any command; they receive a DM
 * with the reason, duration, case number and an "Appeal" button.
 */

const cache = new Map();
const TTL = 60_000;

export function invalidateBan(userId) {
  if (userId) cache.delete(String(userId));
  else cache.clear();
}

/** Active ban of a user or null (cached for a minute, invalidated via NOTIFY). */
export async function getActiveBan(userId, db = getDb()) {
  const id = String(userId);
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < TTL) {
    if (hit.value?.expiresAt && hit.value.expiresAt <= new Date()) cache.delete(id);
    else return hit.value;
  }
  const [row] = await db
    .select()
    .from(bans)
    .where(
      and(
        eq(bans.userId, id),
        eq(bans.active, true),
        or(isNull(bans.expiresAt), sql`${bans.expiresAt} > now()`),
      ),
    )
    .orderBy(desc(bans.id))
    .limit(1);
  cache.set(id, { at: Date.now(), value: row ?? null });
  return row ?? null;
}

async function staffChannel(key) {
  return setting('support').channels?.[key] ?? null;
}

/**
 * @param {{ userId: string, reason: string, durationMs?: number|null, evidence?: string, moderatorId: string,
 *           source?: 'bot'|'panel', appealable?: boolean, notifyUser?: boolean }} input
 */
export async function banUser(
  {
    userId,
    reason,
    durationMs = null,
    evidence = null,
    moderatorId,
    source = 'bot',
    appealable = true,
    notifyUser = true,
  },
  db = getDb(),
) {
  const cleanReason = String(reason ?? '').trim();
  if (cleanReason.length < 3 || cleanReason.length > 1000)
    throw new ValidationError('errors.ban_reason_length');
  if (String(userId) === String(moderatorId)) throw new ValidationError('errors.cannot_ban_self');
  if (isOwner(userId)) throw new PermissionError('errors.cannot_ban_staff');
  const targetStaff = await getStaff(userId, db);
  const moderator = await getStaff(moderatorId, db);
  if (targetStaff && moderator?.role !== 'owner') throw new PermissionError('errors.cannot_ban_staff');

  const expiresAt = durationMs ? new Date(Date.now() + durationMs) : null;
  const ban = await db.transaction(async (tx) => {
    await tx
      .update(bans)
      .set({ active: false, liftedAt: new Date(), liftedBy: moderatorId, liftReason: 'superseded' })
      .where(and(eq(bans.userId, String(userId)), eq(bans.active, true)));
    const [row] = await tx
      .insert(bans)
      .values({
        userId: String(userId),
        reason: cleanReason,
        evidence,
        moderatorId,
        source,
        expiresAt,
        appealable,
      })
      .returning();
    await audit(tx, {
      actorId: moderatorId,
      action: 'user.ban',
      targetType: 'user',
      targetId: userId,
      after: { banId: row.id, reason: cleanReason, expiresAt },
      reason: cleanReason,
      source,
    });
    await pgNotify(tx, CHANNELS.bans, { userId: String(userId) });
    return row;
  });
  invalidateBan(userId);

  let delivered = null;
  if (notifyUser) {
    const user = await getUser(userId, db);
    const result = await notify('ban', {
      userId: String(userId),
      locale: userLocale(user, null, 'en'),
      ban,
      botName: brand().botName,
      supportInvite: brand().supportInvite,
    });
    delivered = result.delivered;
    await db.update(bans).set({ dmDelivered: delivered }).where(eq(bans.id, ban.id));
  }
  const channelId = await staffChannel('modlog');
  if (channelId) {
    await notify('staff.ban', { channelId, ban, delivered, locale: setting('support').staffLocale ?? 'en' });
  }
  return { ...ban, dmDelivered: delivered };
}

export async function unbanUser(
  { userId, reason = '', moderatorId, source = 'bot', notifyUser = true },
  db = getDb(),
) {
  const active = await getActiveBan(userId, db);
  if (!active) throw new AppError('errors.not_banned');
  await db
    .update(bans)
    .set({ active: false, liftedAt: new Date(), liftedBy: moderatorId, liftReason: reason || null })
    .where(and(eq(bans.userId, String(userId)), eq(bans.active, true)));
  await audit(db, {
    actorId: moderatorId,
    action: 'user.unban',
    targetType: 'user',
    targetId: userId,
    before: { banId: active.id },
    reason,
    source,
  });
  await pgNotify(db, CHANNELS.bans, { userId: String(userId) });
  invalidateBan(userId);
  if (notifyUser) {
    const user = await getUser(userId, db);
    await notify('unban', {
      userId: String(userId),
      locale: userLocale(user, null, 'en'),
      reason,
      botName: brand().botName,
    });
  }
  const channelId = await staffChannel('modlog');
  if (channelId) await notify('staff.unban', { channelId, userId, moderatorId, reason, locale: 'en' });
  return active;
}

/** Worker job: deactivate expired temporary bans and tell the users. */
export async function expireBans(db = getDb()) {
  const expired = await db
    .update(bans)
    .set({ active: false, liftedAt: new Date(), liftReason: 'expired' })
    .where(and(eq(bans.active, true), lte(bans.expiresAt, new Date())))
    .returning();
  for (const ban of expired) {
    invalidateBan(ban.userId);
    const user = await getUser(ban.userId, db);
    await notify('ban_expired', {
      userId: ban.userId,
      locale: userLocale(user, null, 'en'),
      botName: brand().botName,
    });
  }
  if (expired.length) await pgNotify(db, CHANNELS.bans, { userId: null });
  return expired.length;
}

export async function banHistory(userId, db = getDb()) {
  return db
    .select()
    .from(bans)
    .where(eq(bans.userId, String(userId)))
    .orderBy(desc(bans.id));
}

export async function listBans({ active = true, limit = 25, offset = 0 } = {}, db = getDb()) {
  const where = active ? eq(bans.active, true) : undefined;
  return db.select().from(bans).where(where).orderBy(desc(bans.id)).limit(limit).offset(offset);
}

/* ───────────────────────────── Appeals ───────────────────────────── */

export async function createAppeal({ userId, banId, text }, db = getDb()) {
  const content = String(text ?? '').trim();
  if (content.length < 20 || content.length > 2000) throw new ValidationError('errors.appeal_length');
  const [ban] = await db
    .select()
    .from(bans)
    .where(eq(bans.id, Number(banId)));
  if (!ban || ban.userId !== String(userId) || !ban.active) throw new AppError('errors.appeal_invalid');
  if (!ban.appealable) throw new AppError('errors.appeal_not_allowed');
  const [pending] = await db
    .select({ id: banAppeals.id })
    .from(banAppeals)
    .where(and(eq(banAppeals.banId, ban.id), eq(banAppeals.status, 'pending')));
  if (pending) throw new AppError('errors.appeal_pending');
  const [appeal] = await db
    .insert(banAppeals)
    .values({ banId: ban.id, userId: String(userId), text: content })
    .returning();
  const channelId = await staffChannel('appeals');
  if (channelId) await notify('staff.appeal', { channelId, appeal, ban, locale: 'en' });
  return appeal;
}

export async function decideAppeal(
  { appealId, accept, response = '', moderatorId, source = 'bot' },
  db = getDb(),
) {
  const [appeal] = await db
    .select()
    .from(banAppeals)
    .where(eq(banAppeals.id, Number(appealId)));
  if (!appeal || appeal.status !== 'pending') throw new AppError('errors.not_found');
  await db
    .update(banAppeals)
    .set({
      status: accept ? 'accepted' : 'rejected',
      reviewedBy: moderatorId,
      reviewedAt: new Date(),
      response,
    })
    .where(eq(banAppeals.id, appeal.id));
  await audit(db, {
    actorId: moderatorId,
    action: accept ? 'appeal.accept' : 'appeal.reject',
    targetType: 'user',
    targetId: appeal.userId,
    after: { appealId: appeal.id, response },
    source,
  });
  if (accept) {
    await unbanUser(
      { userId: appeal.userId, reason: `appeal #${appeal.id}`, moderatorId, source, notifyUser: false },
      db,
    );
  }
  const user = await getUser(appeal.userId, db);
  await notify('appeal_result', {
    userId: appeal.userId,
    locale: userLocale(user, null, 'en'),
    accepted: accept,
    response,
    botName: brand().botName,
  });
  return { ...appeal, status: accept ? 'accepted' : 'rejected' };
}

export async function listAppeals({ status = 'pending', limit = 25 } = {}, db = getDb()) {
  return db
    .select()
    .from(banAppeals)
    .where(eq(banAppeals.status, status))
    .orderBy(desc(banAppeals.id))
    .limit(limit);
}
