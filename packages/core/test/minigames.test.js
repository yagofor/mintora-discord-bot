import { describe, expect, it } from 'vitest';
import { JOB_MAP } from '../src/content/jobs.js';
import { createGame, GAMES, playGame, scoreGame } from '../src/minigames/index.js';

const run = (key, state, actions, start = 0, step = 400) => {
  let current = state;
  let done = false;
  let now = start;
  for (const action of actions) {
    now += step;
    ({ state: current, done } = playGame(key, current, action, now));
    if (done) break;
  }
  return { state: current, done, now };
};

describe('mini-games', () => {
  it('route: perfect play scores high, a mistake scores low', () => {
    const { state } = createGame('route', { rank: 0 }, 1);
    const perfect = run('route', state, ['ready', ...state.seq.map((d) => `dir:${d}`)]);
    expect(perfect.done).toBe(true);
    expect(scoreGame('route', perfect.state)).toBeGreaterThan(0.9);
    const wrong = state.seq[0] === 'up' ? 'down' : 'up';
    const bad = run('route', state, ['ready', `dir:${wrong}`]);
    expect(bad.done).toBe(true);
    expect(scoreGame('route', bad.state)).toBe(0);
  });

  it('order: serving exactly the order scores high', () => {
    const { state } = createGame('order', { rank: 1 }, 2);
    const actions = Object.entries(state.order).flatMap(([item, qty]) =>
      Array.from({ length: qty }, () => `add:${item}`),
    );
    const result = run('order', state, [...actions, 'serve']);
    expect(scoreGame('order', result.state)).toBeGreaterThan(0.8);
    const empty = run('order', state, ['serve']);
    expect(scoreGame('order', empty.state)).toBe(0);
  });

  it.each(['bughunt', 'diagnosis', 'audit'])('%s: correct answers score high', (key) => {
    const { state } = createGame(key, { rank: 2 }, 3);
    const answers = state.rounds.map((round) => `pick:${round.answer}`);
    const result = run(key, state, answers);
    expect(result.done).toBe(true);
    expect(scoreGame(key, result.state)).toBeGreaterThan(0.8);
  });

  it('arbitrage: picking the best trade gives full credit', () => {
    const { state } = createGame('arbitrage', {}, 4);
    const result = run(
      'arbitrage',
      state,
      state.rounds.map((round) => `pick:${round.answer}`),
    );
    expect(scoreGame('arbitrage', result.state)).toBeGreaterThan(0.8);
  });

  it('minegrid: digging finds ores and a cave-in halves the haul', () => {
    const job = JOB_MAP.get('miner');
    const { state } = createGame('minegrid', { rank: 0, loot: job.loot, picks: 7 }, 5);
    const ores = state.tiles.map((tile, index) => (tile.type === 'ore' ? index : -1)).filter((i) => i >= 0);
    const result = run(
      'minegrid',
      state,
      ores.slice(0, 7).map((i) => `dig:${i}`),
    );
    expect(result.done).toBe(true);
    const haul = GAMES.minegrid.haul(result.state);
    expect(Object.keys(haul).length).toBeGreaterThan(0);
    const cave = state.tiles.findIndex((tile) => tile.type === 'cave');
    const crash = run('minegrid', state, [`dig:${ores[0]}`, `dig:${ores[1]}`, `dig:${cave}`]);
    expect(crash.state.caveIn).toBe(true);
    expect(scoreGame('minegrid', crash.state)).toBeLessThan(scoreGame('minegrid', result.state));
  });

  it('harvest: picking only ripe crops wins', () => {
    const { state } = createGame('harvest', {}, 6);
    const ripe = state.tiles.map((tile, index) => (tile === 'ripe' ? index : -1)).filter((i) => i >= 0);
    const result = run(
      'harvest',
      state,
      ripe.map((i) => `pick:${i}`),
      0,
      300,
    );
    expect(result.done).toBe(true);
    expect(scoreGame('harvest', result.state)).toBeGreaterThan(0.9);
  });

  it('fishing: reeling too early fails, quick reaction succeeds', () => {
    const { state } = createGame('fishing', {}, 7);
    const cast = playGame('fishing', state, 'cast', 1000).state;
    const early = playGame('fishing', cast, 'reel', 1500).state;
    expect(scoreGame('fishing', early)).toBe(0.1);
    const good = playGame('fishing', cast, 'reel', cast.biteAt + 500).state;
    expect(scoreGame('fishing', good)).toBeGreaterThan(0.95);
  });

  it('rhythm: hitting every target', () => {
    const { state } = createGame('rhythm', {}, 8);
    const result = run(
      'rhythm',
      state,
      state.targets.map((i) => `hit:${i}`),
      0,
      500,
    );
    expect(scoreGame('rhythm', result.state)).toBeGreaterThan(0.9);
  });
});
