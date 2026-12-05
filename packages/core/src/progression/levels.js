import { users } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { petBonus } from '../assets/pets.js';
import { REFERRAL_LEVEL, rewardReferral } from '../assets/referral.js';
import {
  FEATURE_LEVELS,
  LEVEL_TITLES,
  levelCrate,
  MAX_LEVEL,
  MAX_PRESTIGE,
  xpToNext,
} from '../content/levels.js';
import { withTx } from '../db.js';
import { EFFECTS, effectMultiplier } from '../effects/index.js';
import { AppError } from '../errors.js';
import { addItem } from '../items/index.js';
import { post, sys } from '../ledger/index.js';
import { reward } from '../monetary/index.js';
import { setting } from '../settings/index.js';
import { lockUser } from '../users/index.js';
import { grantTitle } from './cosmetics.js';
import { addSeasonXp } from './season.js';
import { incStat, maxStat } from './stats.js';

export { FEATURE_LEVELS, MAX_LEVEL, xpToNext } from '../content/levels.js';

/** Active personal boost multiplier (xp / work / luck) from consumables. */
export function boostMultiplier(user, kind, now = new Date()) {
  const boost = user?.flags?.boosts?.[kind];
  const consumable = boost && new Date(boost.until) > now ? Number(boost.multiplier) || 1 : 1;
  return consumable * (1 + petBonus(user, kind, now));
}

export const prestigeBonus = (user) => 1 + 0.05 * Math.min(user.prestige ?? 0, MAX_PRESTIGE);

/** Is a feature unlocked for this user? Prestige keeps everything unlocked. */
export function isUnlocked(user, feature) {
  const level = FEATURE_LEVELS[feature] ?? 1;
  return (user.prestige ?? 0) > 0 || user.level >= level;
}

/**
 * Adds XP (with all multipliers), handles level-ups and grants level rewards.
 * Season XP is credited by the caller through `recordActivity`.
 * @returns {Promise<{ gained: number, level: number, levelsGained: number[], rewards: any[] }>}
 */
export async function addXp(tx, userId, baseAmount, { source = 'activity' } = {}) {
  if (!baseAmount || baseAmount <= 0) return { gained: 0, level: null, levelsGained: [], rewards: [] };
  return withTx(tx, async (trx) => {
    const user = await lockUser(trx, userId);
    const multiplier =
      setting('xp').multiplier *
      effectMultiplier(EFFECTS.DOUBLE_XP) *
      prestigeBonus(user) *
      boostMultiplier(user, 'xp');
    const gained = Math.max(1, Math.round(baseAmount * multiplier));
    let level = user.level;
    let xp = user.xp + gained;
    const levelsGained = [];
    while (level < MAX_LEVEL && xp >= xpToNext(level)) {
      xp -= xpToNext(level);
      level++;
      levelsGained.push(level);
    }
    if (level >= MAX_LEVEL) xp = Math.min(xp, xpToNext(MAX_LEVEL));
    await addSeasonXp(trx, user.id, gained);
    await trx
      .update(users)
      .set({ level, xp, totalXp: sql`${users.totalXp} + ${gained}` })
      .where(eq(users.id, user.id));
    const rewards = [];
    for (const newLevel of levelsGained) rewards.push(await grantLevelRewards(trx, user, newLevel));
    if (levelsGained.length) await maxStat(trx, user.id, 'max_level', level);
    if (levelsGained.includes(REFERRAL_LEVEL)) await rewardReferral(trx, user.id);
    await incStat(trx, user.id, `xp_${source}`, gained);
    return { gained, level, levelsGained, rewards };
  });
}

async function grantLevelRewards(tx, user, level) {
  const coins = reward(setting('rewards').levelUpBase * level);
  const result = { level, coins: 0n, crate: null, title: null };
  try {
    await post(
      tx,
      [
        {
          from: sys('treasury'),
          to: { user: user.id, kind: 'wallet' },
          amount: coins,
          type: 'level_reward',
          meta: { level },
        },
      ],
      {
        userId: user.id,
      },
    );
    result.coins = coins;
  } catch {
    // treasury too low — the level up still counts, the coin reward is skipped
  }
  const crate = levelCrate(level);
  if (crate) {
    await addItem(tx, user.id, crate, 1);
    result.crate = crate;
  }
  const title = LEVEL_TITLES[level];
  if (title && (await grantTitle(tx, user.id, title))) result.title = title;
  return result;
}

/** Prestige: back to level 1 with a permanent bonus. Money and items are kept. */
export async function prestige(tx, userId) {
  return withTx(tx, async (trx) => {
    const user = await lockUser(trx, userId);
    if (user.level < MAX_LEVEL) throw new AppError('progress:prestige.not_ready', { level: MAX_LEVEL });
    if (user.prestige >= MAX_PRESTIGE) throw new AppError('progress:prestige.max');
    const [row] = await trx
      .update(users)
      .set({ level: 1, xp: 0, prestige: user.prestige + 1 })
      .where(eq(users.id, user.id))
      .returning();
    await incStat(trx, user.id, 'prestiges', 1);
    return row;
  });
}

/** Progress inside the current level, for progress bars. */
export function levelProgress(user) {
  const needed = xpToNext(user.level);
  return {
    level: user.level,
    xp: user.xp,
    needed,
    ratio: Math.min(1, user.xp / needed),
    max: user.level >= MAX_LEVEL,
  };
}
