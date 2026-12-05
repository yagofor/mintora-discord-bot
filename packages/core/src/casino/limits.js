import { casinoRounds, users } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { getDb, one } from '../db.js';
import { AppError } from '../errors.js';
import { getBalance, sys } from '../ledger/index.js';
import { price } from '../monetary/index.js';
import { FEATURE_LEVELS, isUnlocked } from '../progression/levels.js';
import { setting } from '../settings/index.js';
import { isBankrupt } from '../users/index.js';
import { mulRate } from '../util/money.js';
import { dayStart } from '../util/time.js';

/**
 * Bet limits shared by every casino game (house games, duels, races):
 * minimum bet, VIP maximum, bankruptcy, self-exclusion, personal daily loss
 * limit and the bankroll cap (a single win can never exceed a share of the
 * casino bankroll).
 */

/** VIP max bet for a user (indexed to CPI). */
export function maxBetFor(user) {
  const tiers = setting('casino').vip;
  let limit = tiers[0][1];
  for (const [level, value] of tiers) if (user.level >= level || (user.prestige ?? 0) > 0) limit = value;
  return price(limit);
}

/** VIP tier index (0 = regular). */
export function vipTier(user) {
  const tiers = setting('casino').vip;
  let tier = 0;
  tiers.forEach(([level], index) => {
    if (user.level >= level || (user.prestige ?? 0) > 0) tier = index;
  });
  return tier;
}

export const minBet = () => price(setting('casino').minBet);

/** Net casino loss of a user since local midnight (never negative). */
export async function lossToday(executor, userId) {
  const db = executor ?? getDb();
  const row = await one(
    db,
    sql`SELECT COALESCE(SUM(bet - payout), 0) AS loss FROM ${casinoRounds}
        WHERE user_id = ${String(userId)} AND created_at >= ${dayStart()}`,
  );
  const loss = BigInt(row?.loss ?? 0);
  return loss > 0n ? loss : 0n;
}

export function assertCasinoUnlocked(user, feature = 'casino') {
  if (!isUnlocked(user, feature)) {
    throw new AppError('common:level_locked', { level: FEATURE_LEVELS[feature] ?? 1, current: user.level });
  }
}

/**
 * Effective personal loss limit. Lowering a limit applies at once; raising or
 * removing it only applies after a 24 h cooling-off period.
 */
export function effectiveLossLimit(personal = {}, now = new Date()) {
  if (personal.pendingAt && new Date(personal.pendingAt) <= now) {
    return personal.pendingLimit === 'none' ? null : BigInt(personal.pendingLimit);
  }
  return personal.dailyLossLimit ? BigInt(personal.dailyLossLimit) : null;
}

export function excludedUntil(personal = {}, now = new Date()) {
  const until = personal.excludedUntil ? new Date(personal.excludedUntil) : null;
  return until && until > now ? until : null;
}

/** Personal limits only (used by player-vs-player games where the house pays nothing). */
export async function assertPersonalLimits(tx, user, bet) {
  const cfg = setting('casino');
  if (bet < price(cfg.minBet)) throw new AppError('errors:minimum_amount', { min: price(cfg.minBet) });
  const max = maxBetFor(user);
  if (bet > max) throw new AppError('casino:errors.max_bet', { max });
  if (isBankrupt(user)) throw new AppError('errors:bankrupt', { until: user.bankruptUntil });
  const personal = user.settings?.casino ?? {};
  const excluded = excludedUntil(personal);
  if (excluded) throw new AppError('casino:errors.excluded', { until: excluded });
  const limit = effectiveLossLimit(personal);
  if (limit !== null) {
    const lost = await lossToday(tx, user.id);
    if (lost + bet > limit)
      throw new AppError('casino:errors.loss_limit', { limit, left: limit > lost ? limit - lost : 0n });
  }
}

/** Largest bet the bankroll can cover for a game paying up to `maxMultiplier`. */
export async function bankrollMaxBet(tx, maxMultiplier) {
  if (maxMultiplier <= 1) return null;
  const bankroll = await getBalance(tx, sys('casino'));
  const maxWin = mulRate(bankroll, setting('casino').maxPayoutRatio);
  return (maxWin * 1000n) / BigInt(Math.round((maxMultiplier - 1) * 1000));
}

/** Full validation for games against the house. */
export async function assertBet(tx, user, bet, maxMultiplier) {
  await assertPersonalLimits(tx, user, bet);
  const allowed = await bankrollMaxBet(tx, maxMultiplier);
  if (allowed !== null && bet > allowed) throw new AppError('casino:errors.bankroll', { max: allowed });
}

/**
 * Responsible gaming: personal daily loss limit (`null` removes it) and
 * self-exclusion (can only be extended, never shortened).
 * @returns {Promise<{ applied: boolean, pendingAt: Date | null, limits: object }>}
 */
export async function setCasinoLimits({ userId, dailyLossLimit, excludeDays, db = getDb() }) {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .select()
      .from(users)
      .where(eq(users.id, String(userId)))
      .for('update');
    if (!user) throw new AppError('errors:user_not_found');
    const now = new Date();
    const personal = { ...(user.settings?.casino ?? {}) };
    let pendingAt = null;
    // fold a matured pending change into the stored limit first
    if (personal.pendingAt && new Date(personal.pendingAt) <= now) {
      personal.dailyLossLimit = personal.pendingLimit === 'none' ? null : personal.pendingLimit;
      delete personal.pendingLimit;
      delete personal.pendingAt;
    }
    if (dailyLossLimit !== undefined) {
      const current = personal.dailyLossLimit ? BigInt(personal.dailyLossLimit) : null;
      const next = dailyLossLimit === null ? null : BigInt(dailyLossLimit);
      if (next !== null && next <= 0n) throw new AppError('errors:invalid_amount');
      const loosening = current !== null && (next === null || next > current);
      if (loosening) {
        pendingAt = new Date(now.getTime() + 86_400_000);
        personal.pendingLimit = next === null ? 'none' : next.toString();
        personal.pendingAt = pendingAt.toISOString();
      } else {
        personal.dailyLossLimit = next === null ? null : next.toString();
        delete personal.pendingLimit;
        delete personal.pendingAt;
      }
    }
    if (excludeDays) {
      const days = Math.min(365, Math.max(1, Math.round(excludeDays)));
      const until = new Date(now.getTime() + days * 86_400_000);
      const existing = excludedUntil(personal, now);
      if (!existing || until > existing) personal.excludedUntil = until.toISOString();
    }
    const [row] = await tx
      .update(users)
      .set({
        settings: sql`jsonb_set(COALESCE(${users.settings}, '{}'::jsonb), '{casino}', ${JSON.stringify(personal)}::jsonb)`,
      })
      .where(eq(users.id, user.id))
      .returning();
    return { applied: !pendingAt, pendingAt, limits: await casinoLimits(tx, row) };
  });
}

/** Personal limits as shown in `/casino limits`. */
export async function casinoLimits(executor, user) {
  const personal = user.settings?.casino ?? {};
  const now = new Date();
  return {
    minBet: minBet(),
    maxBet: maxBetFor(user),
    vip: vipTier(user),
    lossToday: await lossToday(executor, user.id),
    dailyLossLimit: effectiveLossLimit(personal, now),
    pendingLimit:
      personal.pendingAt && new Date(personal.pendingAt) > now
        ? personal.pendingLimit === 'none'
          ? null
          : BigInt(personal.pendingLimit)
        : undefined,
    pendingAt: personal.pendingAt && new Date(personal.pendingAt) > now ? new Date(personal.pendingAt) : null,
    excludedUntil: excludedUntil(personal, now),
  };
}
