import { inventory } from '@mintora/db';
import { and, asc, eq } from 'drizzle-orm';
import { getDb } from '../db.js';
import { assertCanSend, dailyTransferLimit, sentLast24h } from '../economy/transfer.js';
import { AppError, ValidationError } from '../errors.js';
import { addItem, countItem, getItem, removeItem } from '../items/index.js';
import { post, wallet } from '../ledger/index.js';
import { isUnlocked } from '../progression/levels.js';
import { incStat } from '../progression/stats.js';
import { createSession, requireActiveSession, updateSession } from '../sessions/index.js';
import { taxLegs, transferTax } from '../tax/index.js';
import { lockUser } from '../users/index.js';

/**
 * Two-party trades. Both players build their offer (items and optionally
 * coins); any change clears both confirmations, and the swap runs in one
 * transaction once both sides confirmed. Coins follow the /pay rules
 * (account age, daily limit, transfer tax). Instance items (numbered
 * collectibles, tools, vehicles) keep their serial and condition.
 */
export const MAX_TRADE_LINES = 8;
const TRADE_TTL_MS = 10 * 60_000;

const emptyOffer = () => ({ coins: '0', items: [] });

function participants(session) {
  return [session.userId, session.state.partner];
}

function assertParticipant(session, userId) {
  if (!participants(session).includes(String(userId))) throw new AppError('errors:not_your_session');
}

export async function startTrade({ userId, partnerId, guildId, channelId, db = getDb() }) {
  if (String(userId) === String(partnerId)) throw new ValidationError('errors:self_target');
  return db.transaction(async (tx) => {
    const [first, second] = [String(userId), String(partnerId)].sort();
    const locked = { [first]: await lockUser(tx, first), [second]: await lockUser(tx, second) };
    for (const user of Object.values(locked)) {
      if (!isUnlocked(user, 'trade')) throw new AppError('assets:trade.errors.locked', { user: user.id });
    }
    return createSession(tx, {
      userId: String(userId),
      kind: 'trade',
      state: {
        partner: String(partnerId),
        offers: { [String(userId)]: emptyOffer(), [String(partnerId)]: emptyOffer() },
        confirmed: {},
      },
      ttlMs: TRADE_TTL_MS,
      guildId,
      channelId,
    });
  });
}

/** Adds (or removes, qty 0) an item line / sets the coin amount of the caller's offer. */
export async function updateOffer({
  sessionId,
  userId,
  itemKey = null,
  quantity = 1,
  coins = null,
  clear = false,
  db = getDb(),
}) {
  return db.transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, { forUpdate: true, kind: 'trade' });
    assertParticipant(session, userId);
    const state = structuredClone(session.state);
    const offer = state.offers[String(userId)];
    if (clear) Object.assign(offer, emptyOffer());
    if (coins !== null) {
      if (typeof coins !== 'bigint' || coins < 0n) throw new ValidationError('errors:invalid_amount');
      if (coins > 0n) {
        const user = await lockUser(tx, userId);
        assertCanSend(user);
      }
      offer.coins = coins.toString();
    }
    if (itemKey) {
      const item = getItem(itemKey);
      if (!item?.enabled) throw new AppError('errors:unknown_item');
      if (!item.tradeable) throw new AppError('assets:auction.errors.not_tradeable');
      const qty = item.stackable ? Math.round(Number(quantity)) : Math.min(1, Math.round(Number(quantity)));
      const others = offer.items.filter((line) => line.key !== itemKey);
      if (qty > 0) {
        const owned = await countItem(tx, userId, itemKey);
        if (owned < qty) throw new AppError('errors:not_enough_items', { have: owned, item: itemKey });
        if (others.length >= MAX_TRADE_LINES)
          throw new AppError('assets:trade.errors.too_many', { max: MAX_TRADE_LINES });
        offer.items = [...others, { key: itemKey, qty }];
      } else {
        offer.items = others;
      }
    }
    state.confirmed = {};
    return updateSession(tx, session.id, { state });
  });
}

async function moveItems(tx, from, to, lines) {
  for (const line of lines) {
    const item = getItem(line.key);
    if (item.stackable) {
      await removeItem(tx, from, line.key, line.qty);
      await addItem(tx, to, line.key, line.qty);
      continue;
    }
    const rows = await tx
      .select()
      .from(inventory)
      .where(and(eq(inventory.userId, from), eq(inventory.itemKey, line.key)))
      .orderBy(asc(inventory.id))
      .limit(line.qty);
    if (rows.length < line.qty)
      throw new AppError('errors:not_enough_items', { have: rows.length, item: line.key });
    for (const row of rows) await tx.update(inventory).set({ userId: to }).where(eq(inventory.id, row.id));
  }
}

/** Confirms the caller's side; when both confirmed the swap executes. */
export async function confirmTrade({ sessionId, userId, db = getDb() }) {
  return db.transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, { forUpdate: true, kind: 'trade' });
    assertParticipant(session, userId);
    const state = structuredClone(session.state);
    state.confirmed[String(userId)] = true;
    const [a, b] = participants(session);
    if (!state.confirmed[a] || !state.confirmed[b])
      return { session: await updateSession(tx, session.id, { state }), done: false };
    const sorted = [a, b].sort();
    const locked = {};
    for (const id of sorted) locked[id] = await lockUser(tx, id);
    const offers = state.offers;
    if (
      !offers[a].items.length &&
      !offers[b].items.length &&
      offers[a].coins === '0' &&
      offers[b].coins === '0'
    ) {
      throw new AppError('assets:trade.errors.empty');
    }
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      const coins = BigInt(offers[from].coins);
      if (coins > 0n) {
        const sender = locked[from];
        assertCanSend(sender);
        const used = await sentLast24h(tx, from);
        if (used + coins > dailyTransferLimit(sender))
          throw new AppError('assets:trade.errors.limit', { user: from });
        const tax = transferTax(coins, sender);
        await post(
          tx,
          [
            {
              from: wallet(from),
              to: wallet(to),
              amount: coins,
              type: 'pay',
              counterpartyId: to,
              meta: { trade: session.id },
            },
            ...taxLegs(wallet(from), tax, 'tax_transfer', { trade: session.id }),
          ],
          {
            userId: from,
          },
        );
      }
      await moveItems(tx, from, to, offers[from].items);
    }
    await incStat(tx, a, 'trades', 1);
    await incStat(tx, b, 'trades', 1);
    const closed = await updateSession(tx, session.id, {
      status: 'settled',
      state: { ...state, completedAt: new Date().toISOString() },
    });
    return { session: closed, done: true };
  });
}

export async function cancelTrade({ sessionId, userId, db = getDb() }) {
  return db.transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, { forUpdate: true, kind: 'trade' });
    assertParticipant(session, userId);
    return updateSession(tx, session.id, {
      status: 'cancelled',
      state: { ...session.state, cancelledBy: String(userId) },
    });
  });
}
