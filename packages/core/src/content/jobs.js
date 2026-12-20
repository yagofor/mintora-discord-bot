/**
 * Careers. Service jobs pay a salary from the treasury; production jobs
 * produce resources that must be sold or crafted. Every job has its own
 * mini-game. Values are real (CPI 100).
 */

export const RANK_XP = Object.freeze([0, 150, 500, 1500, 4000, 10000]);
export const RANK_MULTIPLIER = Object.freeze([1, 1.25, 1.55, 1.9, 2.35, 2.9]);
export const SWITCH_COOLDOWN_MS = 6 * 3_600_000;

/**
 * Loot tables for production jobs: [item, weight, minQty, maxQty, minRank].
 * Rare entries get extra weight from tool luck.
 */
const MINING = [
  ['stone', 40, 2, 5, 0],
  ['coal', 28, 1, 4, 0],
  ['copper_ore', 18, 1, 3, 0],
  ['iron_ore', 14, 1, 3, 0],
  ['silver_ore', 6, 1, 2, 1],
  ['gold_ore', 2.5, 1, 1, 2],
  ['raw_gem', 1, 1, 1, 3],
  ['ancient_relic', 0.08, 1, 1, 4],
];
const FARMING = [
  ['wheat', 38, 2, 6, 0],
  ['potato', 24, 2, 5, 0],
  ['carrot', 22, 2, 5, 0],
  ['corn', 16, 1, 4, 0],
  ['tomato', 14, 1, 4, 1],
  ['strawberry', 7, 1, 3, 2],
  ['coffee_bean', 6, 1, 3, 2],
  ['golden_apple', 0.15, 1, 1, 4],
];
const FISHING = [
  ['junk', 10, 1, 1, 0],
  ['sardine', 36, 1, 4, 0],
  ['trout', 26, 1, 3, 0],
  ['salmon', 12, 1, 2, 1],
  ['tuna', 7, 1, 2, 2],
  ['octopus', 3, 1, 1, 2],
  ['pearl', 0.8, 1, 1, 3],
  ['golden_fish', 0.1, 1, 1, 4],
];
const FORESTRY = [
  ['log', 40, 2, 5, 0],
  ['pine_log', 26, 1, 4, 0],
  ['oak_log', 18, 1, 3, 0],
  ['birch_log', 10, 1, 3, 1],
  ['resin', 8, 1, 2, 1],
  ['ebony_log', 2.5, 1, 1, 3],
  ['ancient_wood', 0.4, 1, 1, 4],
];

export const JOBS = [
  {
    key: 'courier',
    type: 'service',
    emoji: '🛵',
    minigame: 'route',
    level: 1,
    energy: 8,
    pay: 290,
    sector: 'logistics',
  },
  {
    key: 'barista',
    type: 'service',
    emoji: '☕',
    minigame: 'order',
    level: 1,
    energy: 8,
    pay: 320,
    sector: 'food',
  },
  {
    key: 'miner',
    type: 'production',
    emoji: '⛏️',
    minigame: 'minegrid',
    level: 1,
    energy: 10,
    tool: 'pickaxe',
    loot: MINING,
    rolls: 8,
    sector: 'mining',
  },
  {
    key: 'farmer',
    type: 'production',
    emoji: '🌾',
    minigame: 'harvest',
    level: 1,
    energy: 9,
    tool: 'hoe',
    loot: FARMING,
    rolls: 8,
    sector: 'farming',
  },
  {
    key: 'fisher',
    type: 'production',
    emoji: '🎣',
    minigame: 'fishing',
    level: 1,
    energy: 9,
    tool: 'rod',
    loot: FISHING,
    rolls: 6,
    sector: 'fishing',
  },
  {
    key: 'lumberjack',
    type: 'production',
    emoji: '🪓',
    minigame: 'rhythm',
    level: 1,
    energy: 9,
    tool: 'axe',
    loot: FORESTRY,
    rolls: 8,
    sector: 'forestry',
  },
  {
    key: 'trader',
    type: 'service',
    emoji: '📦',
    minigame: 'arbitrage',
    level: 5,
    energy: 10,
    pay: 510,
    diploma: 'certificate_trading',
    sector: 'logistics',
    perks: { marketFee: 0.5 },
  },
  {
    key: 'developer',
    type: 'service',
    emoji: '💻',
    minigame: 'bughunt',
    level: 12,
    energy: 10,
    pay: 740,
    diploma: 'diploma_cs',
    sector: 'tech',
  },
  {
    key: 'lawyer',
    type: 'service',
    emoji: '⚖️',
    minigame: 'audit',
    level: 25,
    energy: 12,
    pay: 1_150,
    diploma: 'diploma_law',
    sector: 'finance',
  },
  {
    key: 'doctor',
    type: 'service',
    emoji: '🩺',
    minigame: 'diagnosis',
    level: 30,
    energy: 12,
    pay: 1_380,
    diploma: 'diploma_medicine',
    sector: 'tech',
  },
];

export const JOB_MAP = new Map(JOBS.map((job) => [job.key, job]));

/** Rank (0-5) reached with a given amount of job XP. */
export function rankFor(xp) {
  let rank = 0;
  for (let i = 0; i < RANK_XP.length; i++) if (xp >= RANK_XP[i]) rank = i;
  return rank;
}

/** Pay / yield multiplier from mini-game score (0–1): 0.6× … 1.6×. */
export const scoreMultiplier = (score) => 0.6 + Math.max(0, Math.min(1, score));

/** Score used by "quick shift" (no mini-game). */
export const QUICK_SHIFT_SCORE = 0.1;
