import { fairRng, sha256 } from './fair.js';
import * as games from './games.js';

/**
 * Re-computes the raw outcome of a round from revealed seeds. The random
 * stream is consumed exactly like the real game, so players can check any past
 * round independently (the formula is documented in `/fair`).
 */
export const VERIFIABLE_GAMES = Object.freeze([
  'coinflip',
  'dice',
  'slots',
  'roulette',
  'wheel',
  'scratch',
  'crash',
  'mines',
  'highlow',
  'blackjack',
]);

export function replayRound(game, { serverSeed, clientSeed, nonce }) {
  const rng = fairRng({ serverSeed, clientSeed, nonce: Number(nonce) });
  switch (game) {
    case 'coinflip':
      return { result: games.coinflip(rng, { side: 'heads' }).result };
    case 'dice':
      return { roll: games.dice(rng, { target: 50 }).roll };
    case 'slots': {
      const { reels, above, below, multiplier } = games.slots(rng);
      return { reels, above, below, multiplier };
    }
    case 'roulette': {
      const { number, color } = games.roulette(rng, { bet: 'red' });
      return { number, color };
    }
    case 'wheel': {
      const { segment, multiplier } = games.wheel(rng);
      return { segment, multiplier };
    }
    case 'scratch': {
      const { grid, multiplier } = games.scratchCard(rng);
      return { grid, multiplier };
    }
    case 'crash':
      return { crashAt: games.crashPoint(rng) };
    case 'mines':
      // the mines of an N-mine game are the first N cells of this order
      return { order: shuffleOrder(rng) };
    case 'highlow':
      return { cards: Array.from({ length: 10 }, () => games.drawCard(rng)) };
    case 'blackjack': {
      const deck = games.shoe(rng, 2);
      return { player: [deck.at(-1), deck.at(-2)], dealer: [deck.at(-3), deck.at(-4)] };
    }
    default:
      return null;
  }
}

/** The Fisher–Yates order `minesLayout` uses before taking the first N cells. */
function shuffleOrder(rng) {
  const cells = Array.from({ length: 25 }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return cells;
}

export const hashMatches = (serverSeed, serverSeedHash) =>
  sha256(serverSeed) === String(serverSeedHash).toLowerCase();
