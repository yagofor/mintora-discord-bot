/**
 * Every admin-tunable value with its default. Stored overrides (settings table)
 * are deep-merged on top of these, so new keys always have sane values.
 * Monetary values are "real" amounts at CPI 100 unless stated otherwise.
 */
export const DEFAULT_SETTINGS = {
  maintenance: { enabled: false, message: '' },

  features: {
    casino: true,
    stocks: true,
    crime: true,
    market: true,
    crafting: true,
    contracts: true,
    businesses: true,
    properties: true,
    pets: true,
    auction: true,
    trade: true,
    lottery: true,
    explore: true,
    heist: true,
  },

  taxes: {
    transfer: 0.03,
    transferNewAccount: 0.08,
    newAccountDays: 14,
    /** [netWorthThreshold, rate] — thresholds scale with CPI */
    income: [
      [0, 0],
      [50_000, 0.05],
      [500_000, 0.1],
      [5_000_000, 0.15],
      [50_000_000, 0.25],
    ],
    vat: 0.08,
    capitalGains: 0.1,
    marketFee: 0.02,
    wealth: { rate: 0.005, percentile: 0.99, minThreshold: 10_000_000, maxPerWeek: 5_000_000 },
    property: 0.01,
    /** Share of every tax that is destroyed instead of returning to the treasury. */
    burnShare: 0.1,
  },

  rewards: {
    daily: 1_000,
    weekly: 7_500,
    monthly: 30_000,
    streakBonus: 0.05,
    streakMaxBonus: 1.5,
    levelUpBase: 250,
    supportJoinBonus: 5_000,
    boosterDaily: 2_500,
    referralReward: 10_000,
    tutorialReward: 2_500,
  },

  monetary: {
    /**
     * Treasury share of total supply considered healthy. Calibrated so the
     * genesis reserve (~95 %) gives ×1 rewards; at 0.35 the factor sat on the
     * 1.5 cap and treasury health no longer steered anything.
     */
    healthTarget: 0.9,
    healthCritical: 0.08,
    healthMin: 0.25,
    healthMax: 1.2,
    /** Immediate CPI jump per unit of supply growth when money is printed. */
    mintShockAlpha: 0.5,
    cpiDailyCap: 0.05,
    demandClamp: [0.85, 1.25],
    neutralRate: 0.2,
    rateMin: 0.02,
    /** Deposit interest is paid from the treasury, so a high cap prints money. */
    rateMax: 0.8,
    /** Deposits must beat inflation by at least this much (%/day). */
    realFloor: 0.03,
    inflationTarget: 0.002,
    /**
     * 'players': the CPI follows money held by players (wallets, banks, term
     * deposits) against what the active population should hold.
     * 'total': legacy, total supply including the treasury.
     */
    moneyDefinition: 'players',
    money: {
      halfLifeHours: 24,
      /** Real growth of money per player per day that is progression, not inflation. */
      organicGrowth: 0.1,
      /** Real money per player below which saving never counts as inflation. */
      perCapitaFloor: 50_000,
      /** Floor on active players so two people cannot swing the price level. */
      minUsers: 10,
      liquidityElasticity: 0.5,
      /** Rewards can shrink to half while players hold far more money than prices absorbed. */
      liquidityMin: 0.5,
      liquidityMax: 1.2,
      /**
       * Idle business revenue scales with activeEma / minUsers down to this
       * floor: while few players are active (economy-wide) one owner's businesses would otherwise print
       * more money than the whole population is expected to hold.
       */
      businessPopulationMin: 0.5,
    },
    population: { baseline: 1000, elasticity: 0.3, maxGrowth: 4 },
    autoExpansion: true,
    expansionWeeklyCap: 0.02,
    autoStimulus: false,
    stimulusRatio: 0.05,
  },

  energy: { max: 100, regenMinutes: 3 },

  bank: {
    baseCapacity: 50_000,
    capacityPerLevel: 0.15,
    depositSpread: 0.05,
    termMultipliers: { 3: 1.3, 7: 1.7, 14: 2.2 },
    earlyBreakPenalty: 0.05,
    minDeposit: 1_000,
  },

  loans: {
    baseLimit: 10_000,
    spread: 0.5,
    maxRiskPremium: 1.5,
    garnish: 0.3,
    graceDays: 3,
    minLevel: 10,
  },

  transfers: {
    minAccountAgeDays: 30,
    minLevel: 3,
    dailyCapBase: 100_000,
    dailyCapPerLevel: 25_000,
  },

  casino: {
    minBet: 10,
    /** Max single payout as a share of the casino bankroll. */
    maxPayoutRatio: 0.01,
    /** Target bankroll as a share of total supply; excess is swept to the treasury. */
    bankrollTarget: 0.02,
    jackpotShare: 0.01,
    duelRake: 0.03,
    /** [minLevel, maxBet (real)] */
    vip: [
      [1, 25_000],
      [20, 250_000],
      [50, 2_000_000],
    ],
  },

  lottery: {
    ticketPrice: 500,
    potShare: 0.7,
    treasuryShare: 0.2,
    burnShare: 0.1,
    maxTickets: 100,
    /** Minimum pot (real) for a new round, funded from the events budget. */
    minPot: 25_000,
  },

  season: {
    /** Premium pass price (real); half burned, half to the treasury. */
    premiumPrice: 150_000,
  },

  progression: {
    /** XP for using any command (at most once per cooldown). */
    commandXp: 3,
    commandXpCooldownSeconds: 60,
  },

  market: {
    elasticity: 0.7,
    decayPerHour: 0.85,
    buyMarkup: 1.25,
    minMultiplier: 0.3,
    maxMultiplier: 3,
  },

  stocks: {
    fee: 0.006,
    spread: 0.004,
    /** Gold's round trip is meant for holding, not intraday flipping. */
    commoditySpread: 0.01,
    impact: 0.5,
    maxPositionShare: 0.1,
    /** Largest single order as a share of the company's shares. */
    maxTradeShare: 0.02,
    /** Activity rows a sector needs in 24h before it moves its stock. */
    signalMinSamples: 30,
    circuitBreaker: 0.15,
    haltMinutes: 10,
  },

  xp: { multiplier: 1, commandXp: 2, commandXpCapPerHour: 60 },

  antiAbuse: {
    minAccountAgeDays: 7,
    rateLimit: { capacity: 8, refillPerSecond: 0.8 },
  },

  support: {
    channels: {},
    roles: {},
    messages: {},
    autoEvents: true,
    autoGiveaways: true,
    activeHours: [11, 24],
    eventIntervalMinutes: [90, 180],
    dailyGiveaway: { enabled: true, prize: 25_000, winners: 3, hours: 6 },
    weeklyGiveaway: { enabled: true, prize: 250_000, winners: 5, hours: 48 },
    eventBudgetWeekly: 2_000_000,
    welcomeDm: true,
    raid: { joins: 10, seconds: 30 },
  },

  logs: { commandRetentionDays: 30, errorRetentionDays: 30 },
};

export const SETTING_KEYS = Object.freeze(Object.keys(DEFAULT_SETTINGS));
