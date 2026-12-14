import { createRng, pick, shuffle, weightedPick } from '../util/random.js';
import { AUDIT_LABELS, DISEASES, SNIPPETS } from './content.js';

/**
 * Pure mini-game engines used by `/work`. Each game exposes:
 *   create(rng, options) → state
 *   act(state, action, now) → { state, done }
 *   score(state, now) → 0..1
 * Rendering lives in the bot; state is stored in interactive sessions.
 */

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
/**
 * Time bonus between 0.7 and 1. Finishing within `targetMs` keeps the full
 * score; slower play loses up to 30 % by 2.5 × the target. Targets include
 * the Discord round trip of every click (~0.5–1 s), so a fast, accurate
 * player can actually reach 100 %.
 */
export const timeFactor = (elapsedMs, targetMs) =>
  clamp(1 - (0.3 * Math.max(0, elapsedMs - targetMs)) / (targetMs * 1.5), 0.7, 1);

const DIRECTIONS = ['up', 'right', 'down', 'left'];
export const ORDER_ITEMS = ['coffee', 'croissant', 'juice', 'donut', 'tea'];

const route = {
  key: 'route',
  create(rng, { rank = 0 } = {}) {
    const length = 4 + Math.min(3, Math.floor(rank / 2));
    return {
      seq: Array.from({ length }, () => pick(DIRECTIONS, rng)),
      input: [],
      phase: 'show',
      failed: false,
    };
  },
  act(state, action, now) {
    if (state.phase === 'show' && action === 'ready')
      return { state: { ...state, phase: 'input', inputAt: now }, done: false };
    if (state.phase !== 'input' || !action.startsWith('dir:')) return { state, done: false };
    const direction = action.slice(4);
    const expected = state.seq[state.input.length];
    if (direction !== expected) return { state: { ...state, failed: true, endedAt: now }, done: true };
    const input = [...state.input, direction];
    const done = input.length === state.seq.length;
    return { state: { ...state, input, ...(done ? { endedAt: now } : {}) }, done };
  },
  score(state) {
    const accuracy = state.input.length / state.seq.length;
    if (state.failed || state.input.length < state.seq.length) return accuracy * 0.8;
    return accuracy * timeFactor((state.endedAt ?? 0) - (state.inputAt ?? 0), state.seq.length * 1600);
  },
};

const order = {
  key: 'order',
  create(rng, { rank = 0 } = {}) {
    const kinds = shuffle(ORDER_ITEMS, rng).slice(0, 2 + (rank >= 2 ? 1 : 0));
    const wanted = Object.fromEntries(
      kinds.map((item) => [item, 1 + Math.floor(rng() * (rank >= 3 ? 3 : 2))]),
    );
    return { order: wanted, tray: {}, startedAt: null };
  },
  act(state, action, now) {
    const startedAt = state.startedAt ?? now;
    if (action === 'serve') return { state: { ...state, startedAt, endedAt: now }, done: true };
    if (action === 'clear') return { state: { ...state, startedAt, tray: {} }, done: false };
    if (action.startsWith('add:')) {
      const item = action.slice(4);
      if (!ORDER_ITEMS.includes(item)) return { state, done: false };
      const tray = { ...state.tray, [item]: Math.min(9, (state.tray[item] ?? 0) + 1) };
      return { state: { ...state, startedAt, tray }, done: false };
    }
    return { state, done: false };
  },
  score(state) {
    const total = Object.values(state.order).reduce((a, b) => a + b, 0);
    let diff = 0;
    for (const item of ORDER_ITEMS) diff += Math.abs((state.order[item] ?? 0) - (state.tray[item] ?? 0));
    const accuracy = clamp(1 - diff / total, 0, 1);
    return accuracy * timeFactor((state.endedAt ?? 0) - (state.startedAt ?? 0), total * 1500 + 2000);
  },
};

/** Generic multi-round quiz helper (bug hunt, diagnosis, audit, arbitrage). */
function quiz(key, makeRound, rounds = 3, targetMs = 6000) {
  return {
    key,
    create(rng, options = {}) {
      return {
        rounds: Array.from({ length: rounds }, (_, index) => makeRound(rng, options, index)),
        answers: [],
        startedAt: null,
      };
    },
    act(state, action, now) {
      if (!action.startsWith('pick:')) return { state, done: false };
      const round = state.rounds[state.answers.length];
      if (!round) return { state, done: true };
      const value = action.slice(5);
      const startedAt = state.startedAt ?? now;
      const answers = [...state.answers, { value, at: now }];
      const done = answers.length >= state.rounds.length;
      return { state: { ...state, startedAt, answers, ...(done ? { endedAt: now } : {}) }, done };
    },
    score(state) {
      if (!state.answers.length) return 0;
      let total = 0;
      state.answers.forEach((answer, index) => {
        total += this.grade(state.rounds[index], answer.value);
      });
      const accuracy = total / state.rounds.length;
      return (
        accuracy * timeFactor((state.endedAt ?? 0) - (state.startedAt ?? 0), state.rounds.length * targetMs)
      );
    },
    grade: (round, value) => (String(round.answer) === String(value) ? 1 : 0),
  };
}

const bughunt = quiz('bughunt', (rng) => {
  const snippet = pick(SNIPPETS, rng);
  return { lines: snippet.lines, answer: snippet.bug };
});

const diagnosis = quiz('diagnosis', (rng) => {
  const disease = pick(DISEASES, rng);
  const others = shuffle(
    DISEASES.filter((entry) => entry.key !== disease.key),
    rng,
  ).slice(0, 3);
  return {
    symptoms: disease.symptoms,
    options: shuffle([disease, ...others], rng).map((entry) => entry.key),
    answer: disease.key,
  };
});

const audit = quiz('audit', (rng, { rank = 0 } = {}) => {
  const labels = shuffle(AUDIT_LABELS, rng).slice(0, 4);
  const wrong = Math.floor(rng() * 4);
  const lines = labels.map((label, index) => {
    const a = 10 * (5 + Math.floor(rng() * (40 + rank * 20)));
    const b = 2 + Math.floor(rng() * 11);
    let c = a * b;
    if (index === wrong) {
      const delta = Math.max(10, Math.round((c * (0.05 + rng() * 0.2)) / 10) * 10);
      c = rng() < 0.5 ? c + delta : Math.max(10, c - delta);
    }
    return { label, a, b, c };
  });
  return { lines, answer: wrong };
});

const arbitrage = {
  ...quiz(
    'arbitrage',
    (rng) => {
      const goods = shuffle(
        ['iron_ingot', 'flour', 'plank', 'glass', 'salmon', 'roasted_coffee', 'steel', 'copper_wire'],
        rng,
      ).slice(0, 3);
      const offers = goods.map((item) => {
        const buy = 50 + Math.floor(rng() * 400);
        const sell = Math.max(10, Math.round(buy * (0.8 + rng() * 0.6)));
        return { item, buy, sell };
      });
      const best = offers.reduce(
        (bestIndex, offer, index, list) =>
          offer.sell - offer.buy > list[bestIndex].sell - list[bestIndex].buy ? index : bestIndex,
        0,
      );
      return { offers, answer: best };
    },
    3,
    7000,
  ),
  grade(round, value) {
    const offer = round.offers[Number(value)];
    const best = round.offers[round.answer];
    const bestProfit = best.sell - best.buy;
    if (!offer || bestProfit <= 0) return offer && offer.sell - offer.buy >= bestProfit ? 1 : 0;
    return clamp((offer.sell - offer.buy) / bestProfit, 0, 1);
  },
};

const minegrid = {
  key: 'minegrid',
  /** options.loot: [item, weight, min, max, minRank][]; options.picks */
  create(rng, { rank = 0, loot = [], picks = 7, luck = 0 } = {}) {
    const available = loot.filter((entry) => entry[4] <= rank);
    const tiles = [];
    for (let i = 0; i < 3; i++) tiles.push({ type: 'cave' });
    for (let i = 0; i < 9; i++) {
      const entry = weightedPick(available, (e) => e[1] * (e[1] < 5 ? 1 + luck * 4 : 1), rng);
      const qty = entry[2] + Math.floor(rng() * (entry[3] - entry[2] + 1));
      tiles.push({ type: 'ore', item: entry[0], qty });
    }
    while (tiles.length < 20) tiles.push({ type: 'rock' });
    return { tiles: shuffle(tiles, rng), revealed: [], picks, caveIn: false };
  },
  act(state, action, now) {
    if (action === 'cashout') return { state: { ...state, endedAt: now }, done: true };
    if (!action.startsWith('dig:')) return { state, done: false };
    const index = Number(action.slice(4));
    if (!(index >= 0 && index < state.tiles.length) || state.revealed.includes(index))
      return { state, done: false };
    const revealed = [...state.revealed, index];
    const tile = state.tiles[index];
    if (tile.type === 'cave')
      return { state: { ...state, revealed, caveIn: true, endedAt: now }, done: true };
    const done = revealed.length >= state.picks;
    return { state: { ...state, revealed, ...(done ? { endedAt: now } : {}) }, done };
  },
  /** Items found (cave-in loses half of the haul). */
  haul(state) {
    const found = {};
    for (const index of state.revealed) {
      const tile = state.tiles[index];
      if (tile.type === 'ore') found[tile.item] = (found[tile.item] ?? 0) + tile.qty;
    }
    if (state.caveIn) for (const key of Object.keys(found)) found[key] = Math.floor(found[key] / 2);
    return Object.fromEntries(Object.entries(found).filter(([, qty]) => qty > 0));
  },
  score(state) {
    const ores = state.revealed.filter((index) => state.tiles[index].type === 'ore').length;
    const base = clamp(ores / Math.max(1, Math.min(state.picks, 9) * 0.75), 0, 1);
    return state.caveIn ? base * 0.5 : base;
  },
};

const harvest = {
  key: 'harvest',
  create(rng, { rank = 0 } = {}) {
    const ripe = 7 + Math.floor(rng() * 3);
    const rotten = 2 + Math.floor(rng() * 3) + Math.min(2, rank);
    const tiles = [
      ...Array.from({ length: ripe }, () => 'ripe'),
      ...Array.from({ length: rotten }, () => 'rotten'),
    ];
    while (tiles.length < 20) tiles.push('unripe');
    return { tiles: shuffle(tiles, rng), picked: [], wrong: [], startedAt: null };
  },
  act(state, action, now) {
    const startedAt = state.startedAt ?? now;
    if (action === 'done') return { state: { ...state, startedAt, endedAt: now }, done: true };
    if (!action.startsWith('pick:')) return { state, done: false };
    const index = Number(action.slice(5));
    if (state.picked.includes(index) || state.wrong.includes(index) || !(index >= 0 && index < 20)) {
      return { state, done: false };
    }
    if (state.tiles[index] === 'ripe') {
      const picked = [...state.picked, index];
      const total = state.tiles.filter((tile) => tile === 'ripe').length;
      const done = picked.length >= total;
      return { state: { ...state, startedAt, picked, ...(done ? { endedAt: now } : {}) }, done };
    }
    return { state: { ...state, startedAt, wrong: [...state.wrong, index] }, done: false };
  },
  score(state) {
    const total = state.tiles.filter((tile) => tile === 'ripe').length;
    const accuracy = clamp((state.picked.length - 0.5 * state.wrong.length) / total, 0, 1);
    return accuracy * timeFactor((state.endedAt ?? 0) - (state.startedAt ?? 0), total * 1200);
  },
};

const fishing = {
  key: 'fishing',
  create(rng) {
    return { phase: 'cast', biteDelay: 2000 + Math.floor(rng() * 4000) };
  },
  act(state, action, now) {
    if (state.phase === 'cast' && action === 'cast') {
      return {
        state: { ...state, phase: 'waiting', castAt: now, biteAt: now + state.biteDelay },
        done: false,
      };
    }
    if (state.phase === 'waiting' && action === 'reel') {
      return { state: { ...state, phase: 'done', reelAt: now, early: now < state.biteAt }, done: true };
    }
    return { state, done: false };
  },
  score(state) {
    if (state.phase !== 'done') return 0;
    if (state.early) return 0.1;
    const reaction = state.reelAt - state.biteAt;
    // the bite has to reach Discord and the click come back (~1 s round trip)
    return clamp(1 - (reaction - 1200) / 2600, 0.1, 1);
  },
};

const rhythm = {
  key: 'rhythm',
  create(rng) {
    return { targets: Array.from({ length: 6 }, () => Math.floor(rng() * 5)), hits: [], startedAt: null };
  },
  act(state, action, now) {
    if (!action.startsWith('hit:')) return { state, done: false };
    const index = Number(action.slice(4));
    const startedAt = state.startedAt ?? now;
    const round = state.hits.length;
    const hits = [...state.hits, index === state.targets[round] ? 1 : 0];
    const done = hits.length >= state.targets.length;
    return { state: { ...state, startedAt, hits, ...(done ? { endedAt: now } : {}) }, done };
  },
  score(state) {
    const accuracy = state.hits.reduce((a, b) => a + b, 0) / state.targets.length;
    return accuracy * timeFactor((state.endedAt ?? 0) - (state.startedAt ?? 0), state.targets.length * 1100);
  },
};

export const GAMES = Object.freeze({
  route,
  order,
  bughunt,
  diagnosis,
  audit,
  minegrid,
  harvest,
  fishing,
  rhythm,
  arbitrage,
});

/** Creates a game state with a seeded RNG (seed stored for audits). */
export function createGame(key, options = {}, seed = Math.floor(Math.random() * 2 ** 31)) {
  const game = GAMES[key];
  if (!game) throw new Error(`Unknown mini-game ${key}`);
  return { key, seed, state: game.create(createRng(seed), options) };
}

export function playGame(key, state, action, now = Date.now()) {
  return GAMES[key].act(state, action, now);
}

export function scoreGame(key, state, now = Date.now()) {
  return clamp(GAMES[key].score(state, now), 0, 1);
}
