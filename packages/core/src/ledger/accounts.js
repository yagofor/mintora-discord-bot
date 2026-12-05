import { accounts } from '@mintora/db';
import { and, eq } from 'drizzle-orm';

/** System accounts. Together with user accounts they hold the entire money supply. */
export const SYSTEM = Object.freeze({
  TREASURY: 'treasury',
  CASINO: 'casino',
  JACKPOT: 'jackpot',
  LOTTERY: 'lottery',
  EVENTS: 'events',
  EXCHANGE: 'exchange',
  ESCROW: 'escrow',
  DEPOSITS: 'deposits',
});

export const SYSTEM_ACCOUNTS = Object.freeze(Object.values(SYSTEM));
export const USER_ACCOUNT_KINDS = Object.freeze(['wallet', 'bank']);

/** Account reference helpers. */
export const sys = (key) => ({ system: key });
export const wallet = (userId) => ({ user: userId, kind: 'wallet' });
export const bank = (userId) => ({ user: userId, kind: 'bank' });

const idCache = new Map();
const cacheKey = (ownerType, ownerId, kind) => `${ownerType}:${ownerId}:${kind}`;

/** Normalizes `{ system }`, `{ user, kind }` or a numeric id. */
export function normalizeRef(ref) {
  if (typeof ref === 'number') return { id: ref };
  if (ref && typeof ref === 'object') {
    if (typeof ref.id === 'number') return { id: ref.id };
    if (ref.system) return { ownerType: 'system', ownerId: ref.system, kind: ref.system };
    if (ref.user) return { ownerType: 'user', ownerId: String(ref.user), kind: ref.kind ?? 'wallet' };
  }
  throw new Error(`Invalid account reference: ${JSON.stringify(ref)}`);
}

/**
 * Resolves (and lazily creates) a ledger account id.
 * Only ids observed through SELECT are cached, never ids created inside a
 * transaction that might still roll back.
 */
export async function resolveAccountId(executor, ref, { create = true } = {}) {
  const n = normalizeRef(ref);
  if (n.id) return n.id;
  const key = cacheKey(n.ownerType, n.ownerId, n.kind);
  const cached = idCache.get(key);
  if (cached) return cached;
  const where = and(
    eq(accounts.ownerType, n.ownerType),
    eq(accounts.ownerId, n.ownerId),
    eq(accounts.kind, n.kind),
  );
  const [found] = await executor.select({ id: accounts.id }).from(accounts).where(where).limit(1);
  if (found) {
    idCache.set(key, found.id);
    return found.id;
  }
  if (!create) return null;
  const [created] = await executor
    .insert(accounts)
    .values({ ownerType: n.ownerType, ownerId: n.ownerId, kind: n.kind })
    .onConflictDoNothing()
    .returning({ id: accounts.id });
  if (created) return created.id;
  const [again] = await executor.select({ id: accounts.id }).from(accounts).where(where).limit(1);
  if (!again) throw new Error(`Unable to create account ${key}`);
  return again.id;
}

export function evictAccountCache(accountId) {
  for (const [key, value] of idCache) if (value === accountId) idCache.delete(key);
}

export function clearAccountCache() {
  idCache.clear();
}

/** Creates the wallet + bank accounts of a user (idempotent). */
export async function ensureUserAccounts(executor, userId) {
  await executor
    .insert(accounts)
    .values(USER_ACCOUNT_KINDS.map((kind) => ({ ownerType: 'user', ownerId: String(userId), kind })))
    .onConflictDoNothing();
}

/** Creates all system accounts (idempotent). */
export async function ensureSystemAccounts(executor) {
  await executor
    .insert(accounts)
    .values(SYSTEM_ACCOUNTS.map((key) => ({ ownerType: 'system', ownerId: key, kind: key })))
    .onConflictDoNothing();
}
