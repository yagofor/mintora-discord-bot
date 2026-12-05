/**
 * Panel-editable settings: which fields of a settings group can be edited,
 * their type and bounds, and the permission required. Types:
 *  - rate: fraction stored (0.03), edited as a percentage (3)
 *  - int / number: plain numbers with bounds
 *  - bool: checkbox
 */
const rate = (path, max = 1) => ({ path, type: 'rate', min: 0, max });
const int = (path, min = 0, max = 1e12) => ({ path, type: 'int', min, max });
const num = (path, min = 0, max = 1e6) => ({ path, type: 'number', min, max });
const bool = (path) => ({ path, type: 'bool' });

export const SETTINGS_GROUPS = {
  taxes: {
    permission: 'economy.settings',
    fields: [
      rate('transfer'),
      rate('transferNewAccount'),
      int('newAccountDays', 0, 365),
      rate('vat'),
      rate('capitalGains'),
      rate('marketFee'),
      rate('property'),
      rate('burnShare'),
      rate('wealth.rate', 0.1),
      rate('wealth.percentile'),
      int('wealth.minThreshold'),
      int('wealth.maxPerWeek'),
    ],
  },
  rewards: {
    permission: 'economy.settings',
    fields: [
      int('daily'),
      int('weekly'),
      int('monthly'),
      rate('streakBonus'),
      num('streakMaxBonus', 1, 10),
      int('levelUpBase'),
      int('supportJoinBonus'),
      int('boosterDaily'),
      int('referralReward'),
      int('tutorialReward'),
    ],
  },
  monetary: {
    permission: 'economy.settings',
    fields: [
      rate('healthTarget'),
      rate('healthCritical'),
      num('mintShockAlpha', 0, 5),
      rate('cpiDailyCap', 0.5),
      num('neutralRate', 0, 5),
      num('rateMin', 0, 5),
      num('rateMax', 0, 10),
      num('realFloor', 0, 1),
      rate('inflationTarget', 0.1),
      bool('autoExpansion'),
      rate('expansionWeeklyCap', 0.2),
      bool('autoStimulus'),
      rate('stimulusRatio', 0.5),
    ],
  },
  bank: {
    permission: 'economy.settings',
    fields: [
      int('baseCapacity'),
      rate('capacityPerLevel'),
      rate('depositSpread'),
      rate('earlyBreakPenalty'),
      int('minDeposit'),
    ],
  },
  loans: {
    permission: 'economy.settings',
    fields: [
      int('baseLimit'),
      num('spread', 0, 5),
      num('maxRiskPremium', 0, 10),
      rate('garnish'),
      int('graceDays', 0, 60),
      int('minLevel', 1, 500),
    ],
  },
  transfers: {
    permission: 'economy.settings',
    fields: [
      int('minAccountAgeDays', 0, 3650),
      int('minLevel', 1, 500),
      int('dailyCapBase'),
      int('dailyCapPerLevel'),
    ],
  },
  casino: {
    permission: 'casino.manage',
    fields: [
      int('minBet', 1),
      rate('maxPayoutRatio', 0.2),
      rate('bankrollTarget', 0.5),
      rate('jackpotShare', 0.2),
      rate('duelRake', 0.5),
    ],
  },
  lottery: {
    permission: 'casino.manage',
    fields: [int('ticketPrice', 1), int('maxTickets', 1, 10_000), int('minPot')],
  },
  stocks: {
    permission: 'market.manage',
    fields: [
      rate('fee', 0.2),
      rate('spread', 0.2),
      rate('commoditySpread', 0.2),
      num('impact', 0, 10),
      rate('maxPositionShare'),
      rate('maxTradeShare'),
      int('signalMinSamples', 0, 100000),
      rate('circuitBreaker'),
      int('haltMinutes', 1, 1440),
    ],
  },
  market: {
    permission: 'market.manage',
    fields: [
      num('elasticity', 0, 10),
      rate('decayPerHour'),
      num('buyMarkup', 1, 10),
      num('minMultiplier', 0.01, 1),
      num('maxMultiplier', 1, 20),
    ],
  },
  xp: {
    permission: 'economy.settings',
    fields: [num('multiplier', 0, 10), int('commandXp', 0, 1000), int('commandXpCapPerHour', 0, 100_000)],
  },
  antiAbuse: {
    permission: 'settings.manage',
    fields: [
      int('minAccountAgeDays', 0, 3650),
      int('rateLimit.capacity', 1, 100),
      num('rateLimit.refillPerSecond', 0.01, 100),
    ],
  },
  support: {
    permission: 'support.manage',
    fields: [
      bool('autoEvents'),
      bool('autoGiveaways'),
      int('activeHours.0', 0, 23),
      int('activeHours.1', 1, 24),
      int('eventIntervalMinutes.0', 10, 1440),
      int('eventIntervalMinutes.1', 10, 1440),
      int('eventBudgetWeekly'),
      bool('dailyGiveaway.enabled'),
      int('dailyGiveaway.prize'),
      int('dailyGiveaway.winners', 1, 20),
      num('dailyGiveaway.hours', 1, 48),
      bool('weeklyGiveaway.enabled'),
      int('weeklyGiveaway.prize'),
      int('weeklyGiveaway.winners', 1, 20),
      num('weeklyGiveaway.hours', 1, 336),
      bool('welcomeDm'),
      int('raid.joins', 2, 500),
      int('raid.seconds', 5, 3600),
    ],
  },
  logs: {
    permission: 'settings.manage',
    fields: [int('commandRetentionDays', 1, 3650), int('errorRetentionDays', 1, 3650)],
  },
};

export const getPath = (object, path) =>
  path.split('.').reduce((node, key) => (node == null ? undefined : node[key]), object);

export function setPath(object, path, value) {
  const keys = path.split('.');
  let node = object;
  for (const key of keys.slice(0, -1)) {
    node[key] ??= {};
    node = node[key];
  }
  node[keys.at(-1)] = value;
  return object;
}

/**
 * Writes one field into a settings patch. Array elements (`activeHours.0`)
 * replace the whole array, because stored arrays are not merged.
 */
export function applyField(patch, current, path, value) {
  const keys = path.split('.');
  const index = keys.findIndex((key) => /^\d+$/.test(key));
  if (index === -1) return setPath(patch, path, value);
  const root = keys.slice(0, index).join('.');
  const array = [...(getPath(patch, root) ?? getPath(current, root) ?? [])];
  array[Number(keys[index])] = value;
  return setPath(patch, root, array);
}

/** Form value → stored value (null when invalid). */
export function coerceField(field, raw) {
  if (field.type === 'bool') return raw === true || raw === 'true' || raw === 'on';
  const text = String(raw ?? '')
    .trim()
    .replace(',', '.');
  if (text === '') return null;
  let value = Number(text);
  if (!Number.isFinite(value)) return null;
  if (field.type === 'rate') value /= 100;
  if (field.type === 'int') value = Math.round(value);
  if (value < field.min || value > field.max) return null;
  return field.type === 'rate' ? Number(value.toFixed(6)) : value;
}

/** Stored value → input value. */
export function displayField(field, value) {
  if (field.type === 'bool') return Boolean(value);
  if (value === undefined || value === null) return '';
  return field.type === 'rate' ? Number((Number(value) * 100).toFixed(4)) : value;
}
