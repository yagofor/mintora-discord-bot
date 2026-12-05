/**
 * Tiered achievements. Each family follows one `user_stats` counter; crossing
 * a threshold unlocks the next tier (I → V). Rewards grow per tier and the
 * last tier of every family grants its badge. Amount thresholds are nominal.
 */
export const TIER_ICONS = Object.freeze(['🥉', '🥈', '🥇', '🏅', '💎']);
export const TIER_NUMERALS = Object.freeze(['I', 'II', 'III', 'IV', 'V']);

/** Real-value coin and XP reward per tier index. */
export const TIER_REWARDS = Object.freeze([
  { coins: 1_000, xp: 100 },
  { coins: 5_000, xp: 300 },
  { coins: 20_000, xp: 800 },
  { coins: 75_000, xp: 2_000 },
  { coins: 250_000, xp: 5_000 },
]);

export const ACHIEVEMENT_CATEGORIES = Object.freeze(['career', 'finance', 'casino', 'crime', 'progress']);

export const ACHIEVEMENTS = Object.freeze([
  /* career & production */
  { key: 'worker', category: 'career', icon: '💼', stat: 'shifts', tiers: [10, 100, 500, 2_000, 10_000] },
  {
    key: 'perfectionist',
    category: 'career',
    icon: '🎯',
    stat: 'perfect_shifts',
    tiers: [5, 50, 250, 1_000],
  },
  {
    key: 'breadwinner',
    category: 'career',
    icon: '💵',
    stat: 'earned_work',
    tiers: [10_000, 100_000, 1_000_000, 10_000_000, 100_000_000],
  },
  { key: 'artisan', category: 'career', icon: '🛠️', stat: 'crafted', tiers: [10, 100, 500, 2_500] },
  { key: 'explorer', category: 'career', icon: '🧭', stat: 'explores', tiers: [10, 50, 200, 1_000] },
  {
    key: 'contractor',
    category: 'career',
    icon: '🏗️',
    stat: 'contract_items',
    tiers: [50, 500, 2_500, 10_000],
  },
  { key: 'foodie', category: 'career', icon: '🍔', stat: 'food_eaten', tiers: [10, 100, 500] },
  { key: 'goldsmith', category: 'career', icon: '🪙', stat: 'gold_refined', tiers: [1, 10, 100] },

  /* finance */
  {
    key: 'merchant',
    category: 'finance',
    icon: '🏪',
    stat: 'market_income',
    tiers: [5_000, 50_000, 500_000, 5_000_000],
  },
  { key: 'investor', category: 'finance', icon: '📈', stat: 'stock_trades', tiers: [5, 50, 250, 1_000] },
  {
    key: 'shareholder',
    category: 'finance',
    icon: '🧾',
    stat: 'dividends',
    tiers: [1_000, 25_000, 250_000, 2_500_000],
  },
  {
    key: 'banker',
    category: 'finance',
    icon: '🏦',
    stat: 'interest_earned',
    tiers: [1_000, 10_000, 100_000, 1_000_000],
  },
  { key: 'saver', category: 'finance', icon: '🔒', stat: 'term_deposits', tiers: [1, 5, 25, 100] },
  { key: 'creditworthy', category: 'finance', icon: '📊', stat: 'loans_repaid_on_time', tiers: [1, 5, 20] },
  {
    key: 'taxpayer',
    category: 'finance',
    icon: '🏛️',
    stat: 'taxes_paid',
    tiers: [1_000, 10_000, 100_000, 1_000_000, 10_000_000],
  },
  {
    key: 'generous',
    category: 'finance',
    icon: '🤝',
    stat: 'sent',
    tiers: [1_000, 10_000, 100_000, 1_000_000],
  },

  /* casino */
  { key: 'gambler', category: 'casino', icon: '🎰', stat: 'casino_rounds', tiers: [50, 500, 5_000, 25_000] },
  { key: 'lucky', category: 'casino', icon: '🍀', stat: 'casino_wins', tiers: [10, 100, 1_000, 10_000] },
  {
    key: 'high_roller',
    category: 'casino',
    icon: '💰',
    stat: 'biggest_win',
    tiers: [10_000, 100_000, 1_000_000, 10_000_000],
  },
  { key: 'duelist', category: 'casino', icon: '⚔️', stat: 'duels_won', tiers: [1, 10, 50, 250] },
  { key: 'jockey', category: 'casino', icon: '🏇', stat: 'races_won', tiers: [1, 10, 50] },
  { key: 'ticket_holder', category: 'casino', icon: '🎫', stat: 'lottery_tickets', tiers: [10, 100, 1_000] },
  { key: 'jackpot', category: 'casino', icon: '🎉', stat: 'lottery_wins', tiers: [1, 3] },

  /* crime */
  { key: 'criminal', category: 'crime', icon: '🦹', stat: 'crimes_succeeded', tiers: [5, 50, 250, 1_000] },
  { key: 'robber', category: 'crime', icon: '💼', stat: 'robs_succeeded', tiers: [1, 10, 50, 250] },
  { key: 'mastermind', category: 'crime', icon: '🏦', stat: 'heists_succeeded', tiers: [1, 10, 50] },
  { key: 'survivor', category: 'crime', icon: '🩹', stat: 'times_robbed', tiers: [1, 10, 50] },

  /* progress */
  { key: 'dedicated', category: 'progress', icon: '📅', stat: 'daily_claims', tiers: [7, 30, 100, 365] },
  { key: 'streaker', category: 'progress', icon: '🔥', stat: 'best_streak', tiers: [7, 30, 100, 365] },
  { key: 'climber', category: 'progress', icon: '⭐', stat: 'max_level', tiers: [10, 25, 50, 75, 100] },
  { key: 'reborn', category: 'progress', icon: '🌟', stat: 'prestiges', tiers: [1, 3, 5, 10] },
  { key: 'collector', category: 'progress', icon: '🎒', stat: 'items_used', tiers: [10, 100, 1_000] },
  { key: 'season_pass', category: 'progress', icon: '🎆', stat: 'season_tiers', tiers: [10, 50, 150, 300] },
]);

export const ACHIEVEMENTS_BY_STAT = Object.freeze(
  ACHIEVEMENTS.reduce((map, achievement) => {
    (map[achievement.stat] ??= []).push(achievement);
    return map;
  }, {}),
);

export const getAchievement = (key) => ACHIEVEMENTS.find((achievement) => achievement.key === key) ?? null;
export const TOTAL_TIERS = ACHIEVEMENTS.reduce((sum, achievement) => sum + achievement.tiers.length, 0);

/** Tier reached for a value (0 = none). */
export function tierFor(achievement, value) {
  let tier = 0;
  for (const threshold of achievement.tiers) if (Number(value) >= threshold) tier++;
  return tier;
}
