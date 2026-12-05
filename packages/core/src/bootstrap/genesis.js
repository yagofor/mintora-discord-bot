import { getEnv } from '@mintora/config';
import { monetaryState, staff, supplyEvents } from '@mintora/db';
import { eq } from 'drizzle-orm';
import { audit } from '../audit/index.js';
import { advisoryXactLock, getDb } from '../db.js';
import { ensureSystemAccounts, post, sys } from '../ledger/index.js';
import { setting } from '../settings/index.js';
import { mulRate, toBig } from '../util/money.js';

/** Initial allocation of the genesis supply to system accounts (share of supply). */
export const GENESIS_ALLOCATIONS = Object.freeze([
  ['casino', 0.02],
  ['exchange', 0.03],
  ['events', 0.002],
  ['jackpot', 0.0002],
]);

/**
 * Creates the money supply exactly once. Safe to run on every deploy.
 * @param {{ db?: any, supply?: bigint }} [options]
 */
export async function runGenesis({ db = getDb(), supply } = {}) {
  const genesisSupply = toBig(supply ?? getEnv().GENESIS_SUPPLY);
  return db.transaction(async (tx) => {
    await advisoryXactLock(tx, 'mintora:genesis');
    const [existing] = await tx.select().from(monetaryState).where(eq(monetaryState.id, 1));
    if (existing) return { created: false, state: existing };

    await ensureSystemAccounts(tx);
    await tx.insert(monetaryState).values({
      id: 1,
      genesisSupply,
      totalSupply: 0n,
      referenceSupply: genesisSupply,
      cpi: 100,
      wageIndex: 100,
      policyRate: setting('monetary').neutralRate,
      confidence: 75,
      phase: 'stable',
    });
    await post(tx, [{ from: null, to: sys('treasury'), amount: genesisSupply, type: 'genesis' }], {
      meta: { reason: 'genesis' },
    });
    await tx.insert(supplyEvents).values({
      kind: 'genesis',
      amount: genesisSupply,
      reason: 'Genesis',
      supplyBefore: 0n,
      supplyAfter: genesisSupply,
      cpiBefore: 100,
      cpiAfter: 100,
    });
    await post(
      tx,
      GENESIS_ALLOCATIONS.map(([key, share]) => ({
        from: sys('treasury'),
        to: sys(key),
        amount: mulRate(genesisSupply, share),
        type: 'allocation',
        meta: { account: key },
      })),
    );
    await audit(tx, { action: 'monetary.genesis', after: { supply: genesisSupply }, source: 'seed' });
    const [state] = await tx.select().from(monetaryState).where(eq(monetaryState.id, 1));
    return { created: true, state };
  });
}

/** Registers OWNER_IDS as owners in the staff table. */
export async function seedOwners({ db = getDb(), ownerIds = getEnv().OWNER_IDS } = {}) {
  for (const userId of ownerIds) {
    await db
      .insert(staff)
      .values({ userId, role: 'owner', note: 'OWNER_IDS' })
      .onConflictDoUpdate({ target: staff.userId, set: { role: 'owner' } });
  }
  return ownerIds.length;
}
