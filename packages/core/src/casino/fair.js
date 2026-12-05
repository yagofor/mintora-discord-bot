import { createHash, createHmac, randomBytes } from 'node:crypto';
import { fairSeeds } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { getDb } from '../db.js';

/**
 * Provably fair randomness.
 *
 * Every player has a secret server seed (only its SHA-256 hash is shown), a
 * client seed they can change and a nonce that increases with every round.
 * Round floats are derived from HMAC-SHA256(serverSeed, `${clientSeed}:${nonce}:${cursor}`).
 * After rotating, the old server seed is revealed so every past round can be
 * verified independently.
 */

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const newServerSeed = () => randomBytes(32).toString('hex');
const newClientSeed = () => randomBytes(8).toString('hex');

/** Deterministic float stream for one round. */
export function fairRng({ serverSeed, clientSeed, nonce }) {
  let cursor = 0;
  let buffer = [];
  return () => {
    if (!buffer.length) {
      const digest = createHmac('sha256', serverSeed).update(`${clientSeed}:${nonce}:${cursor++}`).digest();
      buffer = [];
      for (let i = 0; i + 4 <= digest.length; i += 4) buffer.push(digest.readUInt32BE(i) / 2 ** 32);
    }
    return buffer.shift();
  };
}

export async function ensureSeeds(executor, userId) {
  const db = executor ?? getDb();
  const [existing] = await db
    .select()
    .from(fairSeeds)
    .where(eq(fairSeeds.userId, String(userId)));
  if (existing) return existing;
  const serverSeed = newServerSeed();
  const [row] = await db
    .insert(fairSeeds)
    .values({
      userId: String(userId),
      serverSeed,
      serverSeedHash: sha256(serverSeed),
      clientSeed: newClientSeed(),
    })
    .onConflictDoNothing()
    .returning();
  if (row) return row;
  const [again] = await db
    .select()
    .from(fairSeeds)
    .where(eq(fairSeeds.userId, String(userId)));
  return again;
}

/** Reserves the next nonce and returns the seeds for one round. */
export async function nextRound(tx, userId) {
  await ensureSeeds(tx, userId);
  const [row] = await tx
    .update(fairSeeds)
    .set({ nonce: sql`${fairSeeds.nonce} + 1` })
    .where(eq(fairSeeds.userId, String(userId)))
    .returning();
  return {
    serverSeed: row.serverSeed,
    serverSeedHash: row.serverSeedHash,
    clientSeed: row.clientSeed,
    nonce: row.nonce - 1,
  };
}

/** Public view of the seeds (never exposes the active server seed). */
export async function publicSeeds(executor, userId) {
  const row = await ensureSeeds(executor, userId);
  return {
    serverSeedHash: row.serverSeedHash,
    clientSeed: row.clientSeed,
    nonce: row.nonce,
    previousServerSeed: row.previousServerSeed,
    previousServerSeedHash: row.previousServerSeedHash,
    previousClientSeed: row.previousClientSeed,
    previousNonce: row.previousNonce,
  };
}

/** Reveals the current server seed and starts a new pair. */
export async function rotateSeeds(executor, userId, clientSeed) {
  const db = executor ?? getDb();
  const current = await ensureSeeds(db, userId);
  const serverSeed = newServerSeed();
  const cleanClient = clientSeed
    ? String(clientSeed)
        .slice(0, 32)
        .replace(/[^\w-]/g, '') || newClientSeed()
    : newClientSeed();
  const [row] = await db
    .update(fairSeeds)
    .set({
      previousServerSeed: current.serverSeed,
      previousServerSeedHash: current.serverSeedHash,
      previousClientSeed: current.clientSeed,
      previousNonce: current.nonce,
      serverSeed,
      serverSeedHash: sha256(serverSeed),
      clientSeed: cleanClient,
      nonce: 0,
      rotatedAt: new Date(),
    })
    .where(eq(fairSeeds.userId, String(userId)))
    .returning();
  return row;
}

/** Checks that a revealed server seed matches the hash shown before. */
export const verifySeed = (serverSeed, serverSeedHash) => sha256(serverSeed) === serverSeedHash;
