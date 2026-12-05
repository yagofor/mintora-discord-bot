import { users } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { AppError } from '../errors.js';
import { affordable } from '../income/index.js';
import { addItem } from '../items/index.js';
import { claimOperation, post, sys, wallet } from '../ledger/index.js';
import { reward } from '../monetary/index.js';
import { addXp } from '../progression/levels.js';
import { getStats } from '../progression/stats.js';
import { setting } from '../settings/index.js';
import { lockUser } from '../users/index.js';

/** Onboarding checklist — each step is detected from lifetime stats. */
export const TUTORIAL_STEPS = Object.freeze([
  { key: 'daily', stat: 'daily_claims', command: 'daily' },
  { key: 'work', stat: 'shifts', command: 'work' },
  { key: 'bank', stat: 'deposited', command: 'deposit' },
  { key: 'economy', stat: 'economy_views', command: 'economy' },
  { key: 'shop', stat: 'shop_purchases', command: 'shop' },
]);

export async function tutorialStatus(user) {
  const stats = await getStats(
    null,
    user.id,
    TUTORIAL_STEPS.map((step) => step.stat),
  );
  const steps = TUTORIAL_STEPS.map((step) => ({ ...step, done: (stats[step.stat] ?? 0) > 0 }));
  return {
    steps,
    completed: steps.filter((step) => step.done).length,
    allDone: steps.every((step) => step.done),
    claimed: Boolean(user.flags?.tutorialDone),
  };
}

export async function claimTutorial({ userId, operationId }) {
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'tutorial', userId);
    const user = await lockUser(tx, userId);
    if (user.flags?.tutorialDone) throw new AppError('start:already_claimed');
    const status = await tutorialStatus(user);
    if (!status.allDone) throw new AppError('start:not_finished');
    const amount = await affordable(tx, reward(setting('rewards').tutorialReward));
    await post(tx, [{ from: sys('treasury'), to: wallet(user.id), amount, type: 'tutorial' }], {
      userId: user.id,
    });
    await addItem(tx, user.id, 'crate_common', 1);
    await addItem(tx, user.id, 'energy_potion', 1);
    await tx
      .update(users)
      .set({ flags: sql`${users.flags} || '{"tutorialDone": true}'::jsonb` })
      .where(eq(users.id, user.id));
    const xp = await addXp(tx, user.id, 250, { source: 'tutorial' });
    return { amount, xp };
  });
}
