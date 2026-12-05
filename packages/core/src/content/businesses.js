/**
 * Idle businesses. Revenue accrues per hour up to a storage cap, so owners
 * come back to collect. Optional inputs (player-made goods) boost revenue and
 * create demand in the city market. Values are real (CPI 100).
 */
export const BUSINESSES = [
  { key: 'lemonade', emoji: '🍋', level: 15, cost: 50_000, revenue: 600, capHours: 8, sector: 'food' },
  {
    key: 'food_truck',
    emoji: '🚚',
    level: 15,
    cost: 250_000,
    revenue: 2_600,
    capHours: 10,
    sector: 'food',
    input: { item: 'bread', perHour: 1, boost: 0.15 },
  },
  {
    key: 'cafe',
    emoji: '☕',
    level: 20,
    cost: 900_000,
    revenue: 8_500,
    capHours: 12,
    sector: 'food',
    input: { item: 'roasted_coffee', perHour: 1, boost: 0.2 },
  },
  {
    key: 'workshop',
    emoji: '🛠️',
    level: 25,
    cost: 2_500_000,
    revenue: 22_000,
    capHours: 12,
    sector: 'forestry',
    input: { item: 'plank', perHour: 2, boost: 0.2 },
  },
  {
    key: 'restaurant',
    emoji: '🍝',
    level: 30,
    cost: 7_000_000,
    revenue: 58_000,
    capHours: 14,
    sector: 'food',
    input: { item: 'pizza', perHour: 1, boost: 0.25 },
  },
  {
    key: 'factory',
    emoji: '🏭',
    level: 40,
    cost: 20_000_000,
    revenue: 155_000,
    capHours: 16,
    sector: 'mining',
    input: { item: 'steel', perHour: 1, boost: 0.25 },
  },
  {
    key: 'tech_startup',
    emoji: '💻',
    level: 50,
    cost: 60_000_000,
    revenue: 430_000,
    capHours: 18,
    sector: 'tech',
    input: { item: 'circuit', perHour: 1, boost: 0.3 },
  },
  {
    key: 'casino_resort',
    emoji: '🎰',
    level: 65,
    cost: 200_000_000,
    revenue: 1_300_000,
    capHours: 20,
    sector: 'entertainment',
  },
  {
    key: 'bank_branch',
    emoji: '🏦',
    level: 80,
    cost: 600_000_000,
    revenue: 3_600_000,
    capHours: 24,
    sector: 'finance',
  },
];

export const BUSINESS_MAP = new Map(BUSINESSES.map((business) => [business.key, business]));

export const MAX_BUSINESS_LEVEL = 10;
/** Revenue multiplier per business level. */
export const levelMultiplier = (level) => 1 + 0.25 * (level - 1);
/** Upgrade cost to reach `level + 1` (real). */
export const upgradeCost = (business, level) => Math.round(business.cost * 0.45 * level);
/** Share of revenue lost to operating costs. */
export const UPKEEP = 0.15;
