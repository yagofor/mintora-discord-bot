/**
 * Season pass: 30-day seasons with 50 tiers. Season XP comes from every XP
 * gain plus quest bonuses. The free track rewards everyone; the premium track
 * is unlocked with coins (a large money sink: half burned, half to the
 * treasury). Amounts are real values.
 */
export const SEASON_DAYS = 30;
export const SEASON_TIERS = 50;
export const SEASON_XP_PER_TIER = 1_000;

export const SEASON_THEMES = Object.freeze([
  'gold_rush',
  'neon_city',
  'frontier',
  'deep_sea',
  'skyline',
  'harvest',
]);

/** Leaderboard prizes at season end (real). */
export const SEASON_PRIZES = Object.freeze([
  { rank: 1, coins: 1_000_000, title: 'season_champion' },
  { rank: 2, coins: 500_000, title: 'season_finalist' },
  { rank: 3, coins: 500_000, title: 'season_finalist' },
  { rank: 10, coins: 150_000 },
  { rank: 25, coins: 50_000 },
]);

export function prizeFor(rank) {
  return SEASON_PRIZES.find((prize) => rank <= prize.rank) ?? null;
}

/**
 * Leaderboard prizes need real participation: at least this much season XP
 * (five tiers). Before, a player with 3 XP finished 10th of 10 and got 150k.
 */
export const SEASON_PRIZE_MIN_XP = 5_000;
/** Number of qualified players for which prizes are paid in full. */
export const SEASON_PRIZE_FULL_FIELD = 50;

/**
 * Coin prizes scale with how many players qualified, so a tiny season does
 * not print a fortune for its few participants (10 % minimum, 100 % at 50).
 */
export const prizeScale = (qualified) => Math.min(1, Math.max(0.1, qualified / SEASON_PRIZE_FULL_FIELD));

/**
 * Rewards of a tier (1-based): `{ free, premium }`, each
 * `{ coins?: number, item?: string, qty?: number, title?: string, badge?: string }`.
 */
export function tierRewards(tier) {
  const free = {};
  const premium = {};
  if (tier % 10 === 0) free.item = tier === 50 ? 'crate_epic' : 'crate_rare';
  else if (tier % 5 === 0) free.item = 'xp_boost';
  else if (tier % 3 === 0) free.item = 'energy_potion';
  else free.coins = 400 + tier * 60;

  if (tier === 50) {
    premium.item = 'crate_legendary';
    premium.title = 'season_legend';
    premium.badge = 'season';
  } else if (tier === 25) {
    premium.item = 'crate_seasonal';
    premium.title = 'season_veteran';
  } else if (tier % 10 === 0) premium.item = 'crate_seasonal';
  else if (tier % 5 === 0) premium.item = 'crate_epic';
  else if (tier % 4 === 0) premium.item = 'work_boost';
  else if (tier % 7 === 0) premium.item = 'streak_freeze';
  else premium.coins = 1_200 + tier * 180;
  return { free, premium };
}

export const tierForXp = (xp) => Math.min(SEASON_TIERS, Math.floor(Number(xp) / SEASON_XP_PER_TIER));
