import { accounts, CHANNELS, interactiveSessions, operations, stockOrders, transactions } from '@mintora/db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { getDb, one, withTx } from '../db.js';
import { DuplicateOperationError, InsufficientFundsError } from '../errors.js';
import { toBig } from '../util/money.js';
import { evictAccountCache, normalizeRef, resolveAccountId, SYSTEM } from './accounts.js';

export * from './accounts.js';

/**
 * @typedef {{ system: string } | { user: string, kind?: 'wallet'|'bank' } | number} AccountRef
 * @typedef {{
 *   from: AccountRef | null,
 *   to: AccountRef | null,
 *   amount: bigint | number,
 *   type: string,
 *   userId?: string,
 *   counterpartyId?: string,
 *   meta?: Record<string, unknown>,
 * }} Leg
 */

/**
 * Posts one or more ledger legs atomically.
 * - `from: null` mints new money, `to: null` destroys money.
 * - Account rows are updated in ascending id order (no deadlocks).
 * - Debits use a guarded UPDATE so balances can never go negative.
 * @param {any} tx Drizzle transaction
 * @param {Leg[]} legs
 * @param {{ guildId?: string, actorId?: string, operationId?: string, userId?: string, meta?: object }} [common]
 */
export async function post(tx, legs, common = {}) {
  const resolved = [];
  for (const leg of legs) {
    const amount = toBig(leg.amount);
    if (amount <= 0n) continue;
    const fromId = leg.from ? await resolveAccountId(tx, leg.from) : null;
    const toId = leg.to ? await resolveAccountId(tx, leg.to) : null;
    if (fromId === null && toId === null) throw new Error('A ledger leg needs a source or a destination');
    if (fromId !== null && fromId === toId) continue;
    resolved.push({ ...leg, amount, fromId, toId });
  }
  if (!resolved.length) return [];

  const deltas = new Map();
  let supplyDelta = 0n;
  for (const leg of resolved) {
    if (leg.fromId !== null) deltas.set(leg.fromId, (deltas.get(leg.fromId) ?? 0n) - leg.amount);
    else supplyDelta += leg.amount;
    if (leg.toId !== null) deltas.set(leg.toId, (deltas.get(leg.toId) ?? 0n) + leg.amount);
    else supplyDelta -= leg.amount;
  }

  const orderedIds = [...deltas.keys()].sort((a, b) => a - b);
  for (const accountId of orderedIds) {
    const delta = deltas.get(accountId);
    if (delta === 0n) continue;
    const result = await tx.execute(
      sql`UPDATE accounts SET balance = balance + ${delta}, updated_at = now()
          WHERE id = ${accountId} AND balance + ${delta} >= 0 RETURNING id`,
    );
    if (!result.rows.length) {
      const row = await one(
        tx,
        sql`SELECT owner_type, owner_id, kind, balance FROM accounts WHERE id = ${accountId}`,
      );
      if (!row) {
        evictAccountCache(accountId);
        throw new Error(`Ledger account ${accountId} does not exist`);
      }
      throw new InsufficientFundsError({
        account: row.kind,
        ownerType: row.owner_type,
        ownerId: row.owner_id,
        balance: BigInt(row.balance),
        needed: -delta,
      });
    }
  }

  if (supplyDelta !== 0n) {
    const result = await tx.execute(
      sql`UPDATE monetary_state SET total_supply = total_supply + ${supplyDelta}, updated_at = now()
          WHERE id = 1 AND total_supply + ${supplyDelta} >= 0 RETURNING total_supply`,
    );
    if (!result.rows.length) throw new Error('Monetary state missing or supply underflow');
  }

  const inserted = await tx
    .insert(transactions)
    .values(
      resolved.map((leg) => ({
        type: leg.type,
        fromAccountId: leg.fromId,
        toAccountId: leg.toId,
        amount: leg.amount,
        userId: leg.userId ?? common.userId ?? null,
        counterpartyId: leg.counterpartyId ?? common.counterpartyId ?? null,
        guildId: common.guildId ?? null,
        actorId: common.actorId ?? null,
        operationId: common.operationId ?? null,
        meta: { ...(common.meta ?? {}), ...(leg.meta ?? {}) },
      })),
    )
    .returning({ id: transactions.id, type: transactions.type, amount: transactions.amount });

  const total = resolved.reduce((sum, leg) => sum + leg.amount, 0n);
  await tx.execute(
    sql`SELECT pg_notify(${CHANNELS.transactions}, ${JSON.stringify({
      n: inserted.length,
      id: inserted[inserted.length - 1].id,
      t: resolved[0].type,
      u: resolved[0].userId ?? common.userId ?? null,
      a: total.toString(),
    })})`,
  );
  return inserted;
}

/** Single transfer convenience wrapper. */
export async function transfer(tx, { from, to, amount, type, userId, counterpartyId, meta }, common = {}) {
  return post(tx, [{ from, to, amount, type, userId, counterpartyId, meta }], common);
}

/** Current balance of an account. */
export async function getBalance(executor, ref) {
  const db = executor ?? getDb();
  const id = await resolveAccountId(db, ref);
  const row = await one(db, sql`SELECT balance FROM accounts WHERE id = ${id}`);
  return row ? BigInt(row.balance) : 0n;
}

/** Wallet + bank of a user in one query. */
export async function getUserBalances(executor, userId) {
  const db = executor ?? getDb();
  const list = await db
    .select({ kind: accounts.kind, balance: accounts.balance })
    .from(accounts)
    .where(and(eq(accounts.ownerType, 'user'), eq(accounts.ownerId, String(userId))));
  const result = { wallet: 0n, bank: 0n };
  for (const row of list) result[row.kind] = row.balance;
  return result;
}

/** Balances of several system accounts. */
export async function getSystemBalances(executor, keys = Object.values(SYSTEM)) {
  const db = executor ?? getDb();
  const list = await db
    .select({ key: accounts.ownerId, balance: accounts.balance })
    .from(accounts)
    .where(and(eq(accounts.ownerType, 'system'), inArray(accounts.ownerId, keys)));
  return Object.fromEntries(list.map((row) => [row.key, row.balance]));
}

/**
 * Registers an idempotent operation. Throws DuplicateOperationError when the
 * same id was already processed (e.g. a retried interaction).
 */
export async function claimOperation(tx, id, kind, userId) {
  if (!id) return;
  const [row] = await tx
    .insert(operations)
    .values({ id: String(id), kind, userId: userId ?? null })
    .onConflictDoNothing()
    .returning({ id: operations.id });
  if (!row) throw new DuplicateOperationError(id);
}

/**
 * Verifies the fundamental invariants:
 *  1. Σ balances = total supply
 *  2. escrow account = Σ open escrow obligations
 */
export async function auditLedger(executor) {
  const db = executor ?? getDb();
  const sums = await one(
    db,
    sql`SELECT (SELECT COALESCE(SUM(balance), 0) FROM accounts) AS total,
               (SELECT total_supply FROM monetary_state WHERE id = 1) AS supply,
               (SELECT COUNT(*) FROM accounts WHERE balance < 0) AS negatives`,
  );
  const escrowRow = await one(
    db,
    sql`SELECT
          (SELECT balance FROM accounts WHERE owner_type = 'system' AND owner_id = ${SYSTEM.ESCROW}) AS escrow,
          (SELECT COALESCE(SUM(escrow), 0) FROM ${interactiveSessions} WHERE status = 'active') AS sessions,
          (SELECT COALESCE(SUM(escrow), 0) FROM ${stockOrders} WHERE status = 'open') AS orders,
          (SELECT COALESCE(SUM(s.amount), 0) FROM ipo_subscriptions s JOIN companies c ON c.ticker = s.ticker
            WHERE c.listed = false AND c.ipo IS NOT NULL) AS ipos`,
  );
  const total = BigInt(sums?.total ?? 0);
  const supply = BigInt(sums?.supply ?? 0);
  const escrow = BigInt(escrowRow?.escrow ?? 0);
  const obligations =
    BigInt(escrowRow?.sessions ?? 0) + BigInt(escrowRow?.orders ?? 0) + BigInt(escrowRow?.ipos ?? 0);
  return {
    ok: total === supply && Number(sums?.negatives ?? 0) === 0 && escrow === obligations,
    total,
    supply,
    difference: total - supply,
    escrow,
    escrowObligations: obligations,
    escrowOk: escrow === obligations,
    negativeAccounts: Number(sums?.negatives ?? 0),
  };
}

/** Recent transactions touching any account of a user. */
export async function userTransactions(executor, userId, { limit = 20, offset = 0, type } = {}) {
  const db = executor ?? getDb();
  const filters = [sql`(a_from.owner_id = ${String(userId)} OR a_to.owner_id = ${String(userId)})`];
  if (type) filters.push(sql`t.type = ${type}`);
  const result = await db.execute(sql`
    SELECT t.id, t.type, t.amount, t.created_at, t.meta, t.user_id, t.counterparty_id,
           a_from.owner_type AS from_type, a_from.owner_id AS from_owner, a_from.kind AS from_kind,
           a_to.owner_type AS to_type, a_to.owner_id AS to_owner, a_to.kind AS to_kind
    FROM transactions t
    LEFT JOIN accounts a_from ON a_from.id = t.from_account_id
    LEFT JOIN accounts a_to ON a_to.id = t.to_account_id
    WHERE (a_from.owner_type = 'user' OR a_to.owner_type = 'user') AND ${sql.join(filters, sql` AND `)}
    ORDER BY t.id DESC
    LIMIT ${limit} OFFSET ${offset}`);
  return result.rows.map((row) => {
    const incoming = row.to_type === 'user' && row.to_owner === String(userId);
    const outgoing = row.from_type === 'user' && row.from_owner === String(userId);
    return {
      id: Number(row.id),
      type: row.type,
      amount: BigInt(row.amount),
      createdAt: new Date(row.created_at),
      meta: row.meta,
      direction: incoming && outgoing ? 'internal' : incoming ? 'in' : 'out',
      from: row.from_owner ? { type: row.from_type, owner: row.from_owner, kind: row.from_kind } : null,
      to: row.to_owner ? { type: row.to_type, owner: row.to_owner, kind: row.to_kind } : null,
    };
  });
}

export { normalizeRef, withTx };
