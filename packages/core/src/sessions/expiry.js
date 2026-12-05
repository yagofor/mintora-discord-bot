import { interactiveSessions } from '@mintora/db';
import { and, eq } from 'drizzle-orm';
import { getDb } from '../db.js';
import { post, sys, wallet } from '../ledger/index.js';
import { expiredSessions } from './index.js';

/**
 * Kind-specific expiry handlers. The default refunds the escrowed amount to
 * the session owner, which is always safe (nobody loses money to a timeout).
 */
const handlers = new Map();

export function onSessionExpire(kind, handler) {
  handlers.set(kind, handler);
}

async function defaultExpire(tx, session) {
  if (session.escrow > 0n) {
    await post(
      tx,
      [
        {
          from: sys('escrow'),
          to: wallet(session.userId),
          amount: session.escrow,
          type: 'refund',
          meta: { session: session.id, kind: session.kind },
        },
      ],
      { userId: session.userId },
    );
  }
}

export async function expireSessions({ db = getDb(), limit = 200 } = {}) {
  const list = await expiredSessions(db, limit);
  let count = 0;
  for (const candidate of list) {
    await db.transaction(async (tx) => {
      const [session] = await tx
        .select()
        .from(interactiveSessions)
        .where(and(eq(interactiveSessions.id, candidate.id), eq(interactiveSessions.status, 'active')))
        .for('update');
      if (!session) return;
      const handler = handlers.get(session.kind) ?? defaultExpire;
      await handler(tx, session);
      await tx
        .update(interactiveSessions)
        .set({ status: 'expired', escrow: 0n, updatedAt: new Date() })
        .where(eq(interactiveSessions.id, session.id));
      count++;
    });
  }
  return count;
}
