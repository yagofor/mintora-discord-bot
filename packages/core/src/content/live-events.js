/**
 * Live events in the support server. Everything is played with buttons and
 * modals (no message-content intent). Prizes (real values) come from the
 * events budget; question texts live in the `events` locale namespace.
 */
export const EVENT_TYPES = Object.freeze([
  'trivia',
  'math',
  'chest',
  'boss',
  'prediction',
  'auction',
  'wordhunt',
  'effect',
]);

export const EVENT_WEIGHTS = Object.freeze({
  trivia: 4,
  math: 3,
  chest: 2,
  boss: 3,
  prediction: 2,
  auction: 1,
  wordhunt: 3,
  effect: 2,
});

export const EVENT_DURATION_MINUTES = Object.freeze({
  trivia: 3,
  math: 3,
  chest: 10,
  boss: 15,
  prediction: 30,
  auction: 20,
  wordhunt: 5,
  effect: 60,
});

export const EVENT_PRIZES = Object.freeze({
  trivia: [3_000, 2_000, 1_000],
  math: [3_000, 2_000, 1_000],
  wordhunt: [4_000, 2_000],
  chest: [1_500, 8_000],
  boss: 40_000,
  prediction: 20_000,
});

/** Trivia bank: `correct` is the index of the right answer among a0…a3. */
export const TRIVIA = Object.freeze(
  [
    ['cpi', 1],
    ['inflation', 0],
    ['interest', 2],
    ['dividend', 3],
    ['burn', 1],
    ['treasury', 0],
    ['vat', 2],
    ['gold', 3],
    ['ipo', 0],
    ['bear', 1],
    ['gdp', 2],
    ['gini', 0],
    ['diversify', 3],
    ['collateral', 1],
    ['circuit', 2],
    ['payout', 0],
    ['planets', 2],
    ['ocean', 1],
    ['element', 3],
    ['continent', 0],
    ['speed', 1],
    ['bones', 2],
    ['piano', 3],
    ['honey', 0],
  ].map(([key, correct]) => ({ key, correct })),
);

export const WORDS = Object.freeze({
  en: [
    'economy',
    'treasury',
    'inflation',
    'dividend',
    'interest',
    'portfolio',
    'bankrupt',
    'auction',
    'jackpot',
    'merchant',
    'salary',
    'invoice',
    'monopoly',
    'currency',
    'investor',
    'contract',
    'reserve',
    'exchange',
    'crafting',
    'lottery',
  ],
  tr: [
    'ekonomi',
    'hazine',
    'enflasyon',
    'temettü',
    'faizoran',
    'portföy',
    'iflas',
    'ihale',
    'ikramiye',
    'tüccar',
    'maaşlar',
    'fatura',
    'tekelci',
    'parabirimi',
    'yatırımcı',
    'sözleşme',
    'rezerv',
    'borsacı',
    'üretim',
    'piyango',
  ],
});

/** Items auctioned in live auctions (starting bid real). */
export const AUCTION_LOTS = Object.freeze([
  { item: 'crate_legendary', start: 300_000 },
  { item: 'egg_rare', start: 40_000 },
  { item: 'season_relic', start: 250_000 },
  { item: 'crate_epic', start: 60_000 },
  { item: 'bg_galaxy', start: 500_000 },
]);

export const BOSSES = Object.freeze([
  { key: 'tax_golem', emoji: '🗿' },
  { key: 'inflation_dragon', emoji: '🐉' },
  { key: 'market_kraken', emoji: '🦑' },
  { key: 'debt_titan', emoji: '👹' },
]);

export const GLOBAL_EFFECT_EVENTS = Object.freeze([
  { kind: 'double_xp', multiplier: 2 },
  { kind: 'happy_hour', multiplier: 1.25 },
  { kind: 'gold_rush', multiplier: 1.5 },
]);
