import { users } from '@mintora/db';
import { eq } from 'drizzle-orm';
import { EXPLORE_COOLDOWN_MS, EXPLORE_ENERGY, SCENARIO_MAP, SCENARIOS } from '../content/explore.js';
import { useCooldown } from '../cooldowns/index.js';
import { getDb } from '../db.js';
import { AppError } from '../errors.js';
import { affordable } from '../income/index.js';
import { addItem } from '../items/index.js';
import { getUserBalances, post, sys, wallet } from '../ledger/index.js';
import { reward } from '../monetary/index.js';
import { addXp, boostMultiplier } from '../progression/levels.js';
import { incStat } from '../progression/stats.js';
import { createSession, requireActiveSession, updateSession } from '../sessions/index.js';
import { energyOf, isJailed, lockUser, spendEnergy } from '../users/index.js';
import { pick, randInt, weightedPick } from '../util/random.js';

export { EXPLORE_COOLDOWN_MS, EXPLORE_ENERGY, SCENARIOS } from '../content/explore.js';

export async function startExplore({ userId, guildId }) {
  return getDb().transaction(async (tx) => {
    const user = await lockUser(tx, userId);
    if (isJailed(user)) throw new AppError('errors:jailed', { until: user.jailedUntil });
    await useCooldown(tx, user.id, 'explore', EXPLORE_COOLDOWN_MS);
    await spendEnergy(tx, user.id, EXPLORE_ENERGY);
    const scenario = pick(SCENARIOS);
    const session = await createSession(tx, {
      userId: user.id,
      kind: 'explore',
      state: { scenario: scenario.key },
      ttlMs: 5 * 60_000,
      guildId,
    });
    return { scenario, session };
  });
}

/** Resolves a choice into a weighted outcome and applies it. */
export async function chooseExplore({ userId, sessionId, choice }) {
  return getDb().transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, { forUpdate: true, userId, kind: 'explore' });
    const scenario = SCENARIO_MAP.get(session.state.scenario);
    const outcomes = scenario?.choices?.[choice];
    if (!outcomes) throw new AppError('errors:session_expired');
    const user = await lockUser(tx, userId);
    const luck = boostMultiplier(user, 'luck');
    const outcome = weightedPick(outcomes, (entry) => entry.weight * (entry.coins || entry.item ? luck : 1));
    const result = {
      scenario: scenario.key,
      choice,
      outcome: outcome.key,
      coins: 0n,
      loss: 0n,
      item: null,
      energy: 0,
      xp: null,
    };

    if (outcome.coins) {
      const amount = await affordable(tx, reward(randInt(outcome.coins[0], outcome.coins[1])), {
        allowZero: true,
      });
      if (amount > 0n) {
        await post(
          tx,
          [
            {
              from: sys('treasury'),
              to: wallet(user.id),
              amount,
              type: 'explore',
              meta: { scenario: scenario.key },
            },
          ],
          {
            userId: user.id,
          },
        );
        result.coins = amount;
      }
    }
    if (outcome.loss) {
      const { wallet: cash } = await getUserBalances(tx, user.id);
      const wanted = reward(randInt(outcome.loss[0], outcome.loss[1]));
      const amount = cash < wanted ? cash : wanted;
      if (amount > 0n) {
        await post(
          tx,
          [
            {
              from: wallet(user.id),
              to: sys('treasury'),
              amount,
              type: 'explore_loss',
              meta: { scenario: scenario.key },
            },
          ],
          {
            userId: user.id,
          },
        );
        result.loss = amount;
      }
    }
    if (outcome.item) {
      const [key, min, max] = outcome.item;
      const qty = randInt(min, max);
      await addItem(tx, user.id, key, qty);
      result.item = { key, qty };
    }
    if (outcome.energy) {
      const state = energyOf(user);
      const next = Math.max(0, Math.min(user.energyMax, state.energy + outcome.energy));
      await tx.update(users).set({ energy: next, energyUpdatedAt: new Date() }).where(eq(users.id, user.id));
      result.energy = next - state.energy;
    }
    if (outcome.xp) result.xp = await addXp(tx, user.id, outcome.xp, { source: 'explore' });
    await incStat(tx, user.id, 'explores', 1);
    await updateSession(tx, session.id, {
      status: 'settled',
      state: { ...session.state, choice, outcome: outcome.key },
    });
    return result;
  });
}

export { spendEnergy };
