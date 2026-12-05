import { auditLogs, errorLogs } from '@mintora/db';
import { getDb } from '../db.js';
import { jsonSafe } from '../util/money.js';

/**
 * Append-only audit trail for every privileged or sensitive action
 * (bot admin commands, panel actions, automated monetary operations).
 */
export async function audit(
  executor,
  {
    actorId = null,
    action,
    targetType = null,
    targetId = null,
    before = null,
    after = null,
    reason = null,
    source = 'bot',
  },
) {
  const db = executor ?? getDb();
  await db.insert(auditLogs).values({
    actorId,
    action,
    targetType,
    targetId: targetId === null ? null : String(targetId),
    before: before === null ? null : jsonSafe(before),
    after: after === null ? null : jsonSafe(after),
    reason,
    source,
  });
}

/** Persists an unexpected error with a short reference users can quote to support. */
export async function logError(executor, { source, error, context = {}, reference }) {
  const db = executor ?? getDb();
  const message = error instanceof Error ? error.message : String(error);
  try {
    await db.insert(errorLogs).values({
      source,
      reference: reference ?? null,
      message: message.slice(0, 2000),
      stack: error instanceof Error ? (error.stack ?? '').slice(0, 8000) : null,
      context: jsonSafe(context),
    });
  } catch {
    // never throw from the error logger
  }
}
