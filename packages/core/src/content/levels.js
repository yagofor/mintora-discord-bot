/**
 * Global level system. XP needed for the next level grows smoothly:
 *   xpToNext(L) = round(25 × L^1.4 + 75)
 * Reaching 100 takes a few months of active play; prestige resets to 1.
 */
export const MAX_LEVEL = 100;
export const MAX_PRESTIGE = 10;

export const xpToNext = (level) => Math.round(25 * level ** 1.4 + 75);

/** Total XP required to reach `level` from level 1. */
export function totalXpFor(level) {
  let total = 0;
  for (let l = 1; l < level; l++) total += xpToNext(l);
  return total;
}

/** Feature unlock levels (prestige players keep everything unlocked). */
export const FEATURE_LEVELS = Object.freeze({
  work: 1,
  daily: 1,
  bank: 1,
  shop: 1,
  casino: 1,
  explore: 2,
  pay: 3,
  craft: 3,
  market: 3,
  contracts: 4,
  stocks: 5,
  gold: 5,
  monthly: 5,
  lottery: 5,
  auction: 8,
  trade: 8,
  pets: 8,
  loans: 10,
  insurance: 10,
  crime: 10,
  rob: 10,
  business: 15,
  deposits: 15,
  property: 20,
  heist: 30,
  limitOrders: 30,
  prestige: 100,
});

/** Roadmap shown in `/level rewards`. */
export const UNLOCKS = Object.freeze([
  { level: 2, keys: ['explore'] },
  { level: 3, keys: ['pay', 'craft', 'market'] },
  { level: 4, keys: ['contracts'] },
  { level: 5, keys: ['stocks', 'gold', 'monthly', 'lottery'] },
  { level: 8, keys: ['auction', 'trade', 'pets'] },
  { level: 10, keys: ['loans', 'insurance', 'crime', 'rob', 'title_apprentice'] },
  { level: 15, keys: ['business', 'deposits'] },
  { level: 20, keys: ['property', 'vip1'] },
  { level: 25, keys: ['business_slot', 'title_entrepreneur'] },
  { level: 30, keys: ['heist', 'advanced_jobs', 'limitOrders'] },
  { level: 40, keys: ['business_slot'] },
  { level: 50, keys: ['vip2', 'title_magnate'] },
  { level: 60, keys: ['business_slot'] },
  { level: 75, keys: ['island', 'title_legend'] },
  { level: 100, keys: ['prestige', 'title_immortal'] },
]);

/** Titles granted automatically on level milestones. */
export const LEVEL_TITLES = Object.freeze({
  10: 'apprentice',
  25: 'entrepreneur',
  50: 'magnate',
  75: 'legend',
  100: 'immortal',
});

/** Crate awarded every 5 levels (tier grows with level). */
export function levelCrate(level) {
  if (level % 5 !== 0) return null;
  if (level >= 75) return 'crate_legendary';
  if (level >= 40) return 'crate_epic';
  if (level >= 15) return 'crate_rare';
  return 'crate_common';
}

/** Business slots available at a level (before licenses). */
export function businessSlotsAt(level) {
  if (level < 15) return 0;
  return 1 + [25, 40, 60].filter((milestone) => level >= milestone).length;
}
