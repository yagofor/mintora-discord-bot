/**
 * /explore scenarios. Each choice leads to weighted outcomes. Texts live in
 * i18n under `work:explore.<scenario>`. Reward amounts are real (CPI 100).
 *
 * outcome: { key, weight, coins?: [min,max], loss?: [min,max], item?: [key, min, max], xp?: n, energy?: n }
 */
export const SCENARIOS = [
  {
    key: 'abandoned_mine',
    emoji: '🕳️',
    choices: {
      enter: [
        { key: 'ore', weight: 45, item: ['iron_ore', 2, 5], xp: 25 },
        { key: 'gem', weight: 8, item: ['raw_gem', 1, 1], xp: 40 },
        { key: 'collapse', weight: 30, energy: -10, xp: 10 },
        { key: 'coins', weight: 17, coins: [150, 450], xp: 20 },
      ],
      leave: [{ key: 'safe', weight: 1, xp: 5 }],
    },
  },
  {
    key: 'street_musician',
    emoji: '🎻',
    choices: {
      tip: [
        { key: 'blessing', weight: 60, loss: [20, 60], xp: 30, energy: 10 },
        { key: 'friend', weight: 40, loss: [20, 60], xp: 20, item: ['coffee_cup', 1, 1] },
      ],
      dance: [
        { key: 'crowd', weight: 55, coins: [80, 260], xp: 25 },
        { key: 'trip', weight: 45, energy: -5, xp: 10 },
      ],
      ignore: [{ key: 'nothing', weight: 1, xp: 5 }],
    },
  },
  {
    key: 'lost_wallet',
    emoji: '👛',
    choices: {
      return: [
        { key: 'reward', weight: 75, coins: [200, 600], xp: 40 },
        { key: 'thanks', weight: 25, xp: 60 },
      ],
      keep: [
        { key: 'cash', weight: 55, coins: [250, 700], xp: 10 },
        { key: 'caught', weight: 45, loss: [300, 900], xp: 5 },
      ],
    },
  },
  {
    key: 'fishing_pier',
    emoji: '🌊',
    choices: {
      dive: [
        { key: 'pearl', weight: 12, item: ['pearl', 1, 1], xp: 40 },
        { key: 'fish', weight: 50, item: ['salmon', 1, 3], xp: 20 },
        { key: 'cold', weight: 38, energy: -8, xp: 10 },
      ],
      rest: [{ key: 'relax', weight: 1, energy: 12, xp: 5 }],
    },
  },
  {
    key: 'mysterious_merchant',
    emoji: '🧙',
    choices: {
      buy: [
        { key: 'potion', weight: 50, loss: [150, 300], item: ['energy_potion', 1, 1], xp: 20 },
        { key: 'crate', weight: 20, loss: [150, 300], item: ['crate_common', 1, 1], xp: 25 },
        { key: 'scam', weight: 30, loss: [150, 300], xp: 10 },
      ],
      haggle: [
        { key: 'deal', weight: 45, item: ['apple', 2, 4], xp: 25 },
        { key: 'angry', weight: 55, xp: 10 },
      ],
      walk: [{ key: 'nothing', weight: 1, xp: 5 }],
    },
  },
  {
    key: 'forest_path',
    emoji: '🌲',
    choices: {
      deep: [
        { key: 'wood', weight: 45, item: ['ebony_log', 1, 2], xp: 30 },
        { key: 'lost', weight: 35, energy: -10, xp: 10 },
        { key: 'ancient', weight: 5, item: ['ancient_wood', 1, 1], xp: 60 },
        { key: 'berries', weight: 15, item: ['strawberry', 2, 5], xp: 20 },
      ],
      edge: [{ key: 'logs', weight: 1, item: ['log', 2, 6], xp: 10 }],
    },
  },
  {
    key: 'startup_pitch',
    emoji: '💡',
    choices: {
      invest: [
        { key: 'unicorn', weight: 15, coins: [800, 2000], xp: 50 },
        { key: 'flop', weight: 55, loss: [200, 500], xp: 20 },
        { key: 'breakeven', weight: 30, xp: 25 },
      ],
      advise: [{ key: 'fee', weight: 1, coins: [100, 250], xp: 30 }],
    },
  },
  {
    key: 'old_farm',
    emoji: '🚜',
    choices: {
      help: [
        { key: 'harvest', weight: 70, item: ['wheat', 4, 10], xp: 30 },
        { key: 'golden', weight: 4, item: ['golden_apple', 1, 1], xp: 80 },
        { key: 'tired', weight: 26, energy: -6, xp: 20 },
      ],
      steal: [
        { key: 'veggies', weight: 50, item: ['tomato', 3, 6], xp: 5 },
        { key: 'dog', weight: 50, loss: [100, 300], energy: -5, xp: 5 },
      ],
    },
  },
  {
    key: 'casino_flyer',
    emoji: '🎟️',
    choices: {
      go: [
        { key: 'win', weight: 40, coins: [200, 800], xp: 20 },
        { key: 'lose', weight: 60, loss: [100, 400], xp: 10 },
      ],
      throw: [{ key: 'nothing', weight: 1, xp: 5 }],
    },
  },
  {
    key: 'treasure_map',
    emoji: '🗺️',
    choices: {
      follow: [
        { key: 'chest', weight: 25, coins: [500, 1500], xp: 50 },
        { key: 'crate', weight: 15, item: ['crate_rare', 1, 1], xp: 60 },
        { key: 'fake', weight: 60, energy: -8, xp: 15 },
      ],
      sell: [{ key: 'sold', weight: 1, coins: [120, 300], xp: 15 }],
    },
  },
  {
    key: 'power_outage',
    emoji: '🔌',
    choices: {
      fix: [
        { key: 'paid', weight: 60, coins: [200, 500], xp: 35 },
        { key: 'shock', weight: 40, energy: -12, xp: 15 },
      ],
      wait: [{ key: 'candle', weight: 1, xp: 10, energy: 5 }],
    },
  },
  {
    key: 'charity_run',
    emoji: '🏃',
    choices: {
      run: [
        { key: 'medal', weight: 65, xp: 70, item: ['energy_drink', 1, 1] },
        { key: 'cramp', weight: 35, energy: -10, xp: 30 },
      ],
      donate: [{ key: 'karma', weight: 1, loss: [100, 200], xp: 80 }],
    },
  },
];

export const SCENARIO_MAP = new Map(SCENARIOS.map((scenario) => [scenario.key, scenario]));
export const EXPLORE_ENERGY = 6;
export const EXPLORE_COOLDOWN_MS = 8 * 60_000;
