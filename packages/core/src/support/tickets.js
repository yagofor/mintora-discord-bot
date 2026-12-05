import { tickets } from '@mintora/db';
import { and, eq, inArray, lte } from 'drizzle-orm';
import { TICKET_CATEGORIES, TICKET_IDLE_HOURS } from '../content/support.js';
import { getDb } from '../db.js';
import { AppError, ValidationError } from '../errors.js';

/**
 * Support tickets. Each ticket is a private thread in the support channel;
 * this module keeps the record (category, claim, close reason, rating).
 */
export const MAX_OPEN_TICKETS = 2;
const OPEN = ['open', 'claimed'];

export async function openTickets(userId, { db = getDb() } = {}) {
  return db
    .select()
    .from(tickets)
    .where(and(eq(tickets.userId, String(userId)), inArray(tickets.status, OPEN)));
}

export async function assertCanOpen(userId, { db = getDb() } = {}) {
  const open = await openTickets(userId, { db });
  if (open.length >= MAX_OPEN_TICKETS)
    throw new AppError('support:tickets.errors.too_many', {
      max: MAX_OPEN_TICKETS,
      channel: open[0].channelId,
    });
}

export async function openTicket({ userId, guildId, channelId, category, subject, db = getDb() }) {
  if (!TICKET_CATEGORIES.some((entry) => entry.key === category))
    throw new ValidationError('errors:invalid_input');
  const [row] = await db
    .insert(tickets)
    .values({
      userId: String(userId),
      guildId,
      channelId,
      category,
      subject: String(subject ?? '').slice(0, 200),
    })
    .returning();
  return row;
}

export async function getTicket(ticketId, { db = getDb() } = {}) {
  const [row] = await db
    .select()
    .from(tickets)
    .where(eq(tickets.id, Number(ticketId)));
  return row ?? null;
}

export async function ticketByChannel(channelId, { db = getDb() } = {}) {
  const [row] = await db
    .select()
    .from(tickets)
    .where(eq(tickets.channelId, String(channelId)));
  return row ?? null;
}

export async function claimTicket({ ticketId, staffId, db = getDb() }) {
  const [row] = await db
    .update(tickets)
    .set({ status: 'claimed', claimedBy: String(staffId), lastActivityAt: new Date() })
    .where(and(eq(tickets.id, Number(ticketId)), inArray(tickets.status, OPEN)))
    .returning();
  if (!row) throw new AppError('support:tickets.errors.closed');
  return row;
}

export async function closeTicket({ ticketId, closedBy, reason = null, db = getDb() }) {
  const [row] = await db
    .update(tickets)
    .set({
      status: 'closed',
      closedBy: String(closedBy),
      closeReason: reason ? String(reason).slice(0, 500) : null,
      closedAt: new Date(),
    })
    .where(and(eq(tickets.id, Number(ticketId)), inArray(tickets.status, OPEN)))
    .returning();
  if (!row) throw new AppError('support:tickets.errors.closed');
  return row;
}

export async function rateTicket({ ticketId, userId, rating, db = getDb() }) {
  const value = Math.round(Number(rating));
  if (!(value >= 1 && value <= 5)) throw new ValidationError('errors:invalid_input');
  const [row] = await db
    .update(tickets)
    .set({ rating: value })
    .where(
      and(eq(tickets.id, Number(ticketId)), eq(tickets.userId, String(userId)), eq(tickets.status, 'closed')),
    )
    .returning();
  if (!row) throw new AppError('support:tickets.errors.not_found');
  return row;
}

export async function touchTicket(ticketId, at = new Date(), { db = getDb() } = {}) {
  await db
    .update(tickets)
    .set({ lastActivityAt: at })
    .where(eq(tickets.id, Number(ticketId)));
}

/** Open tickets without activity for `hours` (worker auto-close). */
export async function idleTickets({ hours = TICKET_IDLE_HOURS, db = getDb(), now = new Date() } = {}) {
  return db
    .select()
    .from(tickets)
    .where(
      and(
        inArray(tickets.status, OPEN),
        lte(tickets.lastActivityAt, new Date(now.getTime() - hours * 3_600_000)),
      ),
    );
}
