import { companies, cooldowns, items as itemsTable, securityFlags, transactions, users } from '@mintora/db';
import { and, eq, sql } from 'drizzle-orm';
import { audit } from '../audit/index.js';
import { syncItems } from '../content/sync.js';
import { getDb, one } from '../db.js';
import { AppError, NotFoundError, ValidationError } from '../errors.js';
import { addItem, loadItems, removeItem, requireItem } from '../items/index.js';
import { bank, post, sys, wallet } from '../ledger/index.js';
import { getUser, requireUser } from '../users/index.js';
import { toBig } from '../util/money.js';

export * from './queries.js';

/**
 * Staff actions shared by the web panel (and usable from the bot). Every
 * action is validated, runs in one transaction and leaves an audit entry.
 * Permission checks happen in the calling surface (panel RBAC / bot guard).
 */

function cleanReason(reason) {
  const value = String(reason ?? '').trim();
  if (value.length < 3 || value.length > 500) throw new ValidationError('errors.reason_required');
  return value;
}

/**
 * Corrects a balance through the treasury (never mints): a positive amount
 * moves coins from the treasury to the user, a negative one back.
 * @param {{ userId: string, amount: bigint|number|string, account?: 'wallet'|'bank', reason: string, actorId: string, source?: string }} input
 */
export async function adjustBalance({
  userId,
  amount,
  account = 'wallet',
  reason,
  actorId,
  source = 'panel',
}) {
  const why = cleanReason(reason);
  const value = toBig(amount);
  if (value === 0n) throw new ValidationError('errors.invalid_amount');
  if (!['wallet', 'bank'].includes(account)) throw new ValidationError();
  await requireUser(userId);
  const ref = account === 'bank' ? bank(userId) : wallet(userId);
  const abs = value < 0n ? -value : value;
  return getDb().transaction(async (tx) => {
    await post(
      tx,
      [
        {
          from: value > 0n ? sys('treasury') : ref,
          to: value > 0n ? ref : sys('treasury'),
          amount: abs,
          type: 'admin_adjust',
          userId: String(userId),
          meta: { reason: why, account },
        },
      ],
      { actorId },
    );
    await audit(tx, {
      actorId,
      action: 'user.balance_adjust',
      targetType: 'user',
      targetId: userId,
      after: { amount: value, account },
      reason: why,
      source,
    });
    return { amount: value, account };
  });
}

/** Gives items to a user (shop stock limits and serials apply). */
export async function grantItem({ userId, itemKey, quantity = 1, reason, actorId, source = 'panel' }) {
  const why = cleanReason(reason);
  const qty = Math.trunc(Number(quantity));
  if (!(qty >= 1 && qty <= 10_000)) throw new ValidationError('errors.invalid_amount');
  requireItem(itemKey);
  await requireUser(userId);
  return getDb().transaction(async (tx) => {
    const result = await addItem(tx, userId, itemKey, qty, { meta: { granted: true } });
    await audit(tx, {
      actorId,
      action: 'user.item_grant',
      targetType: 'user',
      targetId: userId,
      after: { itemKey, quantity: qty, serials: result.serials },
      reason: why,
      source,
    });
    return result;
  });
}

/** Takes items away from a user. */
export async function revokeItem({ userId, itemKey, quantity = 1, reason, actorId, source = 'panel' }) {
  const why = cleanReason(reason);
  const qty = Math.trunc(Number(quantity));
  if (!(qty >= 1 && qty <= 10_000)) throw new ValidationError('errors.invalid_amount');
  requireItem(itemKey);
  return getDb().transaction(async (tx) => {
    await removeItem(tx, userId, itemKey, qty);
    await audit(tx, {
      actorId,
      action: 'user.item_revoke',
      targetType: 'user',
      targetId: userId,
      after: { itemKey, quantity: qty },
      reason: why,
      source,
    });
    return { quantity: qty };
  });
}

/** Clears one or all cooldowns of a user. Returns how many were removed. */
export async function resetCooldowns({ userId, key = null, actorId, source = 'panel' }) {
  const where = key
    ? and(eq(cooldowns.userId, String(userId)), eq(cooldowns.key, key))
    : eq(cooldowns.userId, String(userId));
  const removed = await getDb().delete(cooldowns).where(where).returning({ key: cooldowns.key });
  await audit(null, {
    actorId,
    action: 'user.cooldowns_reset',
    targetType: 'user',
    targetId: userId,
    after: { keys: removed.map((row) => row.key) },
    source,
  });
  return removed.length;
}

/** Freezes (no economy actions) or unfreezes an account. */
export async function setFrozen({ userId, frozen, reason = '', actorId, source = 'panel' }) {
  const user = await requireUser(userId);
  await getDb()
    .update(users)
    .set({ frozen: Boolean(frozen) })
    .where(eq(users.id, String(userId)));
  await audit(null, {
    actorId,
    action: frozen ? 'user.freeze' : 'user.unfreeze',
    targetType: 'user',
    targetId: userId,
    before: { frozen: user.frozen },
    after: { frozen: Boolean(frozen) },
    reason: reason || null,
    source,
  });
  return { frozen: Boolean(frozen) };
}

/** Accounts a reversal may touch: user wallets/banks and the treasury. */
const REVERSIBLE = sql`(owner_type = 'user' OR (owner_type = 'system' AND owner_id = 'treasury'))`;

/**
 * Books the opposite leg of a transfer (the original stays untouched and is
 * marked as reversed). Mints, burns and transfers involving escrow, the
 * casino or other system pools cannot be reversed — that would break their
 * own bookkeeping.
 */
export async function reverseTransaction({ transactionId, reason, actorId, source = 'panel' }) {
  const why = cleanReason(reason);
  return getDb().transaction(async (tx) => {
    const [original] = await tx
      .select()
      .from(transactions)
      .where(eq(transactions.id, Number(transactionId)))
      .for('update');
    if (!original) throw new NotFoundError();
    if (original.reversedById) throw new AppError('errors.already_reversed');
    if (original.type === 'reversal' || original.fromAccountId === null || original.toAccountId === null)
      throw new AppError('errors.not_reversible');
    const allowed = await one(
      tx,
      sql`SELECT COUNT(*)::int AS ok FROM accounts WHERE id IN (${original.fromAccountId}, ${original.toAccountId}) AND ${REVERSIBLE}`,
    );
    if (Number(allowed?.ok) !== 2) throw new AppError('errors.not_reversible');
    const [reversal] = await post(
      tx,
      [
        {
          from: Number(original.toAccountId),
          to: Number(original.fromAccountId),
          amount: original.amount,
          type: 'reversal',
          userId: original.userId,
          counterpartyId: original.counterpartyId,
          meta: { of: original.id, originalType: original.type, reason: why },
        },
      ],
      { actorId },
    );
    await tx.update(transactions).set({ reversedById: reversal.id }).where(eq(transactions.id, original.id));
    await audit(tx, {
      actorId,
      action: 'ledger.reverse',
      targetType: 'transaction',
      targetId: original.id,
      after: { reversalId: reversal.id, amount: original.amount },
      reason: why,
      source,
    });
    return { reversalId: reversal.id, amount: original.amount };
  });
}

/** Marks a security flag as reviewed. */
export async function resolveFlag({ flagId, status = 'resolved', actorId, source = 'panel' }) {
  if (!['resolved', 'dismissed', 'open'].includes(status)) throw new ValidationError();
  const [row] = await getDb()
    .update(securityFlags)
    .set({ status, reviewedBy: actorId })
    .where(eq(securityFlags.id, Number(flagId)))
    .returning();
  if (!row) throw new NotFoundError();
  await audit(null, {
    actorId,
    action: `security.flag_${status}`,
    targetType: 'user',
    targetId: row.userId,
    after: { flagId: row.id, kind: row.kind },
    source,
  });
  return row;
}

const ITEM_FIELDS = ['basePrice', 'sellValue', 'inShop', 'enabled', 'levelReq', 'tradeable'];

/** Edits an item definition; the content sync keeps panel edits (`customized`). */
export async function updateItem({ key, patch, actorId, source = 'panel' }) {
  const db = getDb();
  const [before] = await db.select().from(itemsTable).where(eq(itemsTable.key, key));
  if (!before) throw new NotFoundError('errors.unknown_item');
  const values = {};
  for (const field of ITEM_FIELDS) if (patch[field] !== undefined) values[field] = patch[field];
  for (const field of ['basePrice', 'sellValue'])
    if (values[field] !== undefined && values[field] !== null) {
      values[field] = toBig(values[field]);
      if (values[field] < 0n) throw new ValidationError('errors.invalid_amount');
    }
  if (values.levelReq !== undefined)
    values.levelReq = Math.max(1, Math.min(500, Math.trunc(values.levelReq)));
  const [after] = await db
    .update(itemsTable)
    .set({ ...values, customized: true, updatedAt: new Date() })
    .where(eq(itemsTable.key, key))
    .returning();
  await audit(db, {
    actorId,
    action: 'item.update',
    targetType: 'item',
    targetId: key,
    before: pick(before, Object.keys(values)),
    after: pick(after, Object.keys(values)),
    source,
  });
  await loadItems(db).catch(() => {});
  return after;
}

/** Drops the panel overrides of an item and restores the code-defined values right away. */
export async function resetItem({ key, actorId, source = 'panel' }) {
  const db = getDb();
  const [row] = await db
    .update(itemsTable)
    .set({ customized: false })
    .where(eq(itemsTable.key, key))
    .returning({ key: itemsTable.key });
  if (!row) throw new NotFoundError('errors.unknown_item');
  await syncItems(db);
  await loadItems(db).catch(() => {});
  await audit(null, { actorId, action: 'item.reset', targetType: 'item', targetId: key, source });
  return row;
}

/** Halts (minutes > 0) or resumes (0) trading of a stock. */
export async function haltCompany({ ticker, minutes, actorId, source = 'panel' }) {
  const until = minutes > 0 ? new Date(Date.now() + minutes * 60_000) : null;
  const [row] = await getDb()
    .update(companies)
    .set({ haltedUntil: until })
    .where(eq(companies.ticker, String(ticker).toUpperCase()))
    .returning({ ticker: companies.ticker });
  if (!row) throw new NotFoundError();
  await audit(null, {
    actorId,
    action: until ? 'stocks.halt' : 'stocks.resume',
    targetType: 'company',
    targetId: row.ticker,
    after: { haltedUntil: until },
    source,
  });
  return { ticker: row.ticker, haltedUntil: until };
}

function pick(object, keys) {
  return Object.fromEntries(keys.map((key) => [key, object?.[key] ?? null]));
}

/** True when a Discord user id is known to the bot. */
export const userExists = async (userId) => Boolean(await getUser(userId));
