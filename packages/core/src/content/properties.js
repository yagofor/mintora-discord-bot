/**
 * Real estate. Every tier has a hard global limit — once all units are sold
 * they can only change hands between players (auction house), so scarce
 * properties appreciate with demand and inflation.
 */
export const PROPERTIES = [
  {
    key: 'studio',
    emoji: '🏚️',
    tier: 1,
    price: 150_000,
    limit: 20_000,
    rentPerDay: 1_200,
    level: 20,
    energyMax: 5,
  },
  {
    key: 'apartment',
    emoji: '🏢',
    tier: 2,
    price: 600_000,
    limit: 10_000,
    rentPerDay: 5_200,
    level: 25,
    energyMax: 10,
  },
  {
    key: 'house',
    emoji: '🏡',
    tier: 3,
    price: 2_000_000,
    limit: 5_000,
    rentPerDay: 18_000,
    level: 30,
    energyMax: 15,
    bankCapacity: 500_000,
  },
  {
    key: 'villa',
    emoji: '🏘️',
    tier: 4,
    price: 9_000_000,
    limit: 1_500,
    rentPerDay: 85_000,
    level: 45,
    energyMax: 20,
    bankCapacity: 2_000_000,
  },
  {
    key: 'mansion',
    emoji: '🏰',
    tier: 5,
    price: 40_000_000,
    limit: 400,
    rentPerDay: 400_000,
    level: 60,
    energyMax: 30,
    bankCapacity: 10_000_000,
  },
  {
    key: 'skyscraper',
    emoji: '🌆',
    tier: 6,
    price: 180_000_000,
    limit: 100,
    rentPerDay: 1_900_000,
    level: 70,
    energyMax: 30,
    bankCapacity: 40_000_000,
  },
  {
    key: 'island',
    emoji: '🏝️',
    tier: 7,
    price: 600_000_000,
    limit: 25,
    rentPerDay: 6_500_000,
    level: 75,
    energyMax: 50,
    bankCapacity: 150_000_000,
  },
];

export const PROPERTY_MAP = new Map(PROPERTIES.map((property) => [property.key, property]));

/** Rent can accumulate for at most this many days before it must be collected. */
export const RENT_CAP_DAYS = 3;
