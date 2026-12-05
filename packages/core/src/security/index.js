import { securityFlags } from '@mintora/db';
import { and, eq, gt, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { notify } from '../ports/notifier.js';
import { setting } from '../settings/index.js';
import { jsonSafe } from '../util/money.js';

/**
 * Anti-abuse signals reviewed by staff in the panel. The most important one
 * for a fixed-supply economy is "alt account funneling": many fresh accounts
 * sending their starter rewards to one main account.
 */
export async function flag(executor, { userId, kind, severity = 1, details = {} }) {
  const db = executor ?? getDb();
  const [recent] = await db
    .select({ id: securityFlags.id })
    .from(securityFlags)
    .where(
      and(
        eq(securityFlags.userId, String(userId)),
        eq(securityFlags.kind, kind),
        eq(securityFlags.status, 'open'),
        gt(securityFlags.createdAt, new Date(Date.now() - 6 * 3_600_000)),
      ),
    )
    .limit(1);
  if (recent) return null;
  const [row] = await db
    .insert(securityFlags)
    .values({ userId: String(userId), kind, severity, details: jsonSafe(details) })
    .returning();
  const channelId = setting('support').channels?.modlog;
  if (channelId && severity >= 2) await notify('staff.security', { channelId, flag: row, locale: 'en' });
  return row;
}

/**
 * After a transfer: does the recipient receive money from several young
 * accounts within 24 hours?
 */
export async function checkFunnel(executor, { recipientId }) {
  const db = executor ?? getDb();
  const result = await db.execute(sql`
    SELECT COUNT(DISTINCT t.user_id) AS senders
    FROM transactions t
    JOIN users u ON u.id = t.user_id
    WHERE t.type = 'pay' AND t.counterparty_id = ${String(recipientId)}
      AND t.created_at > now() - interval '24 hours'
      AND u.created_at > now() - interval '14 days'`);
  const senders = Number(result.rows[0]?.senders ?? 0);
  if (senders >= 3) {
    return flag(db, {
      userId: recipientId,
      kind: 'alt_funnel',
      severity: senders >= 6 ? 3 : 2,
      details: { senders },
    });
  }
  return null;
}
