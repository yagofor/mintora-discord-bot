import { interactiveSessions } from '@mintora/db';
import { and, eq, lte, sql } from 'drizzle-orm';
import { customAlphabet } from 'nanoid';
import { getDb } from '../db.js';
import { AppError } from '../errors.js';
import { jsonSafe, toBig } from '../util/money.js';

const sessionId = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 12);

/**
 * Server-side state for multi-step interactions. Buttons only carry the
 * session id, so state can never be forged by the client and survives restarts.
 */
export async function createSession(
  executor,
  { userId, kind, state = {}, escrow = 0n, ttlMs = 10 * 60_000, guildId = null, channelId = null },
) {
  const db = executor ?? getDb();
  const id = sessionId();
  const [row] = await db
    .insert(interactiveSessions)
    .values({
      id,
      userId: String(userId),
      kind,
      state: jsonSafe(state),
      escrow: toBig(escrow),
      guildId,
      channelId,
      expiresAt: new Date(Date.now() + ttlMs),
    })
    .returning();
  return row;
}

export async function getSession(executor, id, { forUpdate = false } = {}) {
  const db = executor ?? getDb();
  let query = db.select().from(interactiveSessions).where(eq(interactiveSessions.id, id));
  if (forUpdate) query = query.for('update');
  const [row] = await query;
  return row ?? null;
}

/** Loads an active session or throws a friendly "expired" error. */
export async function requireActiveSession(executor, id, { forUpdate = false, userId, kind } = {}) {
  const session = await getSession(executor, id, { forUpdate });
  if (!session || session.status !== 'active') throw new AppError('errors.session_expired');
  if (session.expiresAt < new Date()) throw new AppError('errors.session_expired');
  if (userId && session.userId !== String(userId)) throw new AppError('errors.not_your_session');
  if (kind && session.kind !== kind) throw new AppError('errors.session_expired');
  return session;
}

export async function updateSession(executor, id, { state, escrow, messageId, channelId, ttlMs, status }) {
  const db = executor ?? getDb();
  const patch = { updatedAt: new Date() };
  if (state !== undefined) patch.state = jsonSafe(state);
  if (escrow !== undefined) patch.escrow = toBig(escrow);
  if (messageId !== undefined) patch.messageId = messageId;
  if (channelId !== undefined) patch.channelId = channelId;
  if (status !== undefined) patch.status = status;
  if (ttlMs !== undefined) patch.expiresAt = new Date(Date.now() + ttlMs);
  const [row] = await db
    .update(interactiveSessions)
    .set(patch)
    .where(eq(interactiveSessions.id, id))
    .returning();
  return row;
}

export async function closeSession(executor, id, status = 'settled', state) {
  return updateSession(executor, id, { status, escrow: 0n, ...(state ? { state } : {}) });
}

/** Active session of a kind for a user (e.g. "one blackjack table at a time"). */
export async function findActiveSession(executor, userId, kind) {
  const db = executor ?? getDb();
  const [row] = await db
    .select()
    .from(interactiveSessions)
    .where(
      and(
        eq(interactiveSessions.userId, String(userId)),
        eq(interactiveSessions.kind, kind),
        eq(interactiveSessions.status, 'active'),
        sql`${interactiveSessions.expiresAt} > now()`,
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Sessions past their expiry that still hold state (processed by the worker). */
export async function expiredSessions(executor, limit = 100) {
  const db = executor ?? getDb();
  return db
    .select()
    .from(interactiveSessions)
    .where(and(eq(interactiveSessions.status, 'active'), lte(interactiveSessions.expiresAt, new Date())))
    .limit(limit);
}
