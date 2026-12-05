/**
 * Pure casino game logic. Every function receives a provably fair `rng`
 * (float stream) and returns a multiplier (payout = bet × multiplier).
 * House edges are encoded here and verified by Monte Carlo tests.
 */

export const HOUSE = Object.freeze({
  coinflip: 0.02,
  dice: 0.02,
  crash: 0.03,
  mines: 0.02,
  highlow: 0.02,
  plinko: 0.03,
});

/* ───────────── Coinflip: 1.96× ───────────── */
export function coinflip(rng, { side }) {
  const result = rng() < 0.5 ? 'heads' : 'tails';
  return { result, win: result === side, multiplier: result === side ? 2 * (1 - HOUSE.coinflip) : 0 };
}

/* ───────────── Dice: roll under (or over) a target ───────────── */
/** `target` is the win chance in percent (2–95). "over" wins on rolls ≥ 100 − target. */
export function dice(rng, { target, direction = 'under' }) {
  const t = clampDiceTarget(target);
  const roll = Math.floor(rng() * 10_000) / 100;
  const win = direction === 'over' ? roll >= 100 - t : roll < t;
  const payoutMultiplier = diceMultiplier(t);
  return {
    roll,
    target: t,
    direction: direction === 'over' ? 'over' : 'under',
    win,
    multiplier: win ? payoutMultiplier : 0,
    payoutMultiplier,
  };
}
export const clampDiceTarget = (target) => Math.min(95, Math.max(2, Math.round(Number(target) || 50)));
export const diceMultiplier = (target) =>
  Math.floor((((1 - HOUSE.dice) * 100) / clampDiceTarget(target)) * 10_000) / 10_000;

/* ───────────── Slots: 3 reels ───────────── */
export const SLOT_SYMBOLS = Object.freeze([
  { symbol: '🍒', weight: 34 },
  { symbol: '🍋', weight: 26 },
  { symbol: '🍊', weight: 18 },
  { symbol: '🍇', weight: 12 },
  { symbol: '🔔', weight: 6 },
  { symbol: '⭐', weight: 3 },
  { symbol: '7️⃣', weight: 0.8 },
  { symbol: '💎', weight: 0.2 },
]);
const SLOT_TOTAL = SLOT_SYMBOLS.reduce((sum, entry) => sum + entry.weight, 0);
/** Three-of-a-kind multipliers; 💎💎💎 additionally wins the progressive jackpot. */
export const SLOT_PAYTABLE = Object.freeze({
  '🍒': 5.5,
  '🍋': 10,
  '🍊': 20,
  '🍇': 40,
  '🔔': 100,
  '⭐': 300,
  '7️⃣': 1000,
  '💎': 2500,
});
export const SLOT_TWO_CHERRIES = 1.5;

function reel(rng) {
  let roll = rng() * SLOT_TOTAL;
  for (const entry of SLOT_SYMBOLS) {
    roll -= entry.weight;
    if (roll < 0) return entry.symbol;
  }
  return SLOT_SYMBOLS[0].symbol;
}

export function slots(rng) {
  const reels = [reel(rng), reel(rng), reel(rng)];
  let multiplier = 0;
  let jackpot = false;
  if (reels[0] === reels[1] && reels[1] === reels[2]) {
    multiplier = SLOT_PAYTABLE[reels[0]];
    jackpot = reels[0] === '💎';
  } else if (reels.filter((symbol) => symbol === '🍒').length === 2) {
    multiplier = SLOT_TWO_CHERRIES;
  }
  // decorative rows above/below the payline
  const above = [reel(rng), reel(rng), reel(rng)];
  const below = [reel(rng), reel(rng), reel(rng)];
  return { reels, above, below, multiplier, jackpot, win: multiplier > 0 };
}

/* ───────────── Roulette (European, single zero) ───────────── */
export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const ROULETTE_BETS = Object.freeze([
  'red',
  'black',
  'odd',
  'even',
  'low',
  'high',
  'dozen1',
  'dozen2',
  'dozen3',
  'number',
]);

export function roulette(rng, { bet, number }) {
  const n = Math.floor(rng() * 37);
  const color = n === 0 ? 'green' : RED.has(n) ? 'red' : 'black';
  let win = false;
  let payout = 0;
  switch (bet) {
    case 'red':
    case 'black':
      win = color === bet;
      payout = 2;
      break;
    case 'odd':
      win = n !== 0 && n % 2 === 1;
      payout = 2;
      break;
    case 'even':
      win = n !== 0 && n % 2 === 0;
      payout = 2;
      break;
    case 'low':
      win = n >= 1 && n <= 18;
      payout = 2;
      break;
    case 'high':
      win = n >= 19;
      payout = 2;
      break;
    case 'dozen1':
    case 'dozen2':
    case 'dozen3': {
      const index = Number(bet.slice(-1));
      win = n >= (index - 1) * 12 + 1 && n <= index * 12;
      payout = 3;
      break;
    }
    case 'number':
      win = n === Number(number);
      payout = 36;
      break;
    default:
      break;
  }
  return { number: n, color, win, multiplier: win ? payout : 0 };
}

/* ───────────── Wheel of fortune ───────────── */
export const WHEEL = Object.freeze([
  { multiplier: 0, weight: 31.2 },
  { multiplier: 0.5, weight: 22 },
  { multiplier: 1.2, weight: 20 },
  { multiplier: 1.5, weight: 13 },
  { multiplier: 2, weight: 7.4 },
  { multiplier: 3, weight: 4 },
  { multiplier: 5, weight: 1.8 },
  { multiplier: 10, weight: 0.6 },
]);
const WHEEL_TOTAL = WHEEL.reduce((sum, entry) => sum + entry.weight, 0);
export function wheel(rng) {
  let roll = rng() * WHEEL_TOTAL;
  let index = 0;
  for (; index < WHEEL.length; index++) {
    roll -= WHEEL[index].weight;
    if (roll < 0) break;
  }
  const segment = WHEEL[Math.min(index, WHEEL.length - 1)];
  return {
    segment: Math.min(index, WHEEL.length - 1),
    multiplier: segment.multiplier,
    win: segment.multiplier >= 1,
  };
}

/* ───────────── Crash ───────────── */
/** Crash point with a 3% house edge (≈3% instant busts at 1.00×). */
export function crashPoint(rng) {
  const r = rng();
  const point = (1 - HOUSE.crash) / (1 - r);
  return Math.min(CRASH_MAX, Math.max(1, Math.floor(point * 100) / 100));
}
export const CRASH_MAX = 100;
/** Multiplier shown after `ms` milliseconds (grows exponentially). */
export const crashMultiplierAt = (ms) => Math.floor(Math.exp(0.00006 * ms) * 100) / 100;
export const crashTimeFor = (multiplier) => Math.log(multiplier) / 0.00006;

/* ───────────── Mines (5×5) ───────────── */
export function minesLayout(rng, mines) {
  const cells = Array.from({ length: 25 }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return cells.slice(0, mines).sort((a, b) => a - b);
}
/** Multiplier after `revealed` safe picks with `mines` mines (house edge applied, capped). */
export function minesMultiplier(mines, revealed) {
  if (revealed <= 0) return 1;
  let multiplier = 1;
  for (let i = 0; i < revealed; i++) multiplier *= (25 - i) / (25 - mines - i);
  return Math.min(MINES_MAX, Math.floor(multiplier * (1 - HOUSE.mines) * 100) / 100);
}
export const MINES_MAX = 50;

/* ───────────── Higher / lower ───────────── */
export const CARD_RANKS = Object.freeze(['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']);
export const CARD_SUITS = Object.freeze(['♠️', '♥️', '♦️', '♣️']);
export const drawCard = (rng) => ({ rank: Math.floor(rng() * 13), suit: Math.floor(rng() * 4) });
/** Probability of the next card being strictly higher / lower (ties lose). */
export function highLowOdds(rank) {
  return { higher: (12 - rank) / 13, lower: rank / 13 };
}
export const highLowStep = (probability) =>
  probability > 0 ? Math.floor(((1 - HOUSE.highlow) / probability) * 100) / 100 : 0;
export const HIGHLOW_MAX = 20;

/* ───────────── Blackjack ───────────── */
export function shoe(rng, decks = 6) {
  const cards = [];
  for (let d = 0; d < decks; d++)
    for (let s = 0; s < 4; s++) for (let r = 0; r < 13; r++) cards.push({ rank: r, suit: s });
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}
const cardValue = (card) => (card.rank === 0 ? 11 : Math.min(10, card.rank + 1));
export function handValue(hand) {
  let total = 0;
  let aces = 0;
  for (const card of hand) {
    total += cardValue(card);
    if (card.rank === 0) aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}
export const isBlackjack = (hand) => hand.length === 2 && handValue(hand).total === 21;

/** Dealer draws to 17 (stands on soft 17). Mutates and returns the dealer hand. */
export function dealerPlay(dealer, deck) {
  while (handValue(dealer).total < 17) dealer.push(deck.pop());
  return dealer;
}

/** Final multiplier for a finished blackjack hand. */
export function blackjackOutcome(player, dealer, doubled = false) {
  const p = handValue(player).total;
  const d = handValue(dealer).total;
  const stake = doubled ? 2 : 1;
  if (p > 21) return { result: 'bust', multiplier: 0 };
  if (isBlackjack(player) && !isBlackjack(dealer)) return { result: 'blackjack', multiplier: 2.5 };
  if (isBlackjack(dealer) && !isBlackjack(player)) return { result: 'lose', multiplier: 0 };
  if (d > 21 || p > d) return { result: 'win', multiplier: 2 * stake };
  if (p === d) return { result: 'push', multiplier: stake };
  return { result: 'lose', multiplier: 0 };
}

/* ───────────── Scratch card ───────────── */
/** Prize table (multiplier of the card price → probability). RTP ≈ 85%. */
export const SCRATCH_PRIZES = Object.freeze([
  { symbol: '🍀', prize: 1, chance: 0.12 },
  { symbol: '🍒', prize: 2, chance: 0.08 },
  { symbol: '🔔', prize: 5, chance: 0.03 },
  { symbol: '⭐', prize: 10, chance: 0.012 },
  { symbol: '💰', prize: 25, chance: 0.004 },
  { symbol: '💎', prize: 100, chance: 0.001 },
  { symbol: '👑', prize: 500, chance: 0.0002 },
]);
export const SCRATCH_SYMBOLS = Object.freeze(SCRATCH_PRIZES.map((entry) => entry.symbol));

/**
 * The outcome is drawn first from the prize table, then a 3×3 grid is built
 * that shows exactly three winning symbols (or no triple on a losing card).
 */
export function scratchCard(rng) {
  let roll = rng();
  let prize = null;
  for (const entry of SCRATCH_PRIZES) {
    if (roll < entry.chance) {
      prize = entry;
      break;
    }
    roll -= entry.chance;
  }
  const grid = Array(9).fill(null);
  const positions = Array.from({ length: 9 }, (_, i) => i);
  for (let i = positions.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [positions[i], positions[j]] = [positions[j], positions[i]];
  }
  let cursor = 0;
  if (prize) for (let i = 0; i < 3; i++) grid[positions[cursor++]] = prize.symbol;
  const others = SCRATCH_SYMBOLS.filter((symbol) => symbol !== prize?.symbol);
  const counts = {};
  while (cursor < 9) {
    const symbol = others[Math.floor(rng() * others.length)];
    if ((counts[symbol] ?? 0) >= 2) continue;
    counts[symbol] = (counts[symbol] ?? 0) + 1;
    grid[positions[cursor++]] = symbol;
  }
  return { grid, symbol: prize?.symbol ?? null, multiplier: prize ? prize.prize : 0, win: Boolean(prize) };
}

/* ───────────── Horse race (fixed odds) ───────────── */
export const RACE_EDGE = 0.05;
export const RACE_LANES = 6;

/**
 * A race card: every horse gets a public form rating (40–100); its win chance
 * is proportional to form². Odds pay (1 − edge) / chance, so every horse
 * returns the same 95% in expectation — favourites win often but pay little.
 */
export function raceField(rng, lanes = RACE_LANES) {
  const form = Array.from({ length: lanes }, () => 40 + Math.floor(rng() * 61));
  const weights = form.map((value) => value * value);
  const total = weights.reduce((sum, value) => sum + value, 0);
  const chances = weights.map((value) => value / total);
  const odds = chances.map((p) => Math.max(1.01, Math.floor(((1 - RACE_EDGE) / p) * 100) / 100));
  return { form, chances, odds };
}

/**
 * Runs a race: the winner is drawn from the chances, then an animation is
 * generated in which the winner crosses the line first (positions 0…1).
 */
export function raceRun(rng, chances, frameCount = 5) {
  let roll = rng();
  let winner = chances.length - 1;
  for (let i = 0; i < chances.length; i++) {
    roll -= chances[i];
    if (roll < 0) {
      winner = i;
      break;
    }
  }
  const finals = chances.map((_, i) => (i === winner ? 1 : 0.6 + rng() * 0.36));
  const last = chances.map(() => 0);
  const frames = [];
  for (let step = 1; step <= frameCount; step++) {
    const positions = finals.map((final, i) => {
      if (step === frameCount) return i === winner ? 1 : Math.max(final, last[i]);
      const target = final * (step / frameCount) * (0.75 + rng() * 0.5);
      return Math.min(0.97, Math.max(last[i], target));
    });
    positions.forEach((value, i) => {
      last[i] = value;
    });
    frames.push(positions.map((value) => Math.round(value * 1000) / 1000));
  }
  return { winner, frames };
}

/** Largest possible multiplier per game (used for bankroll limits). */
export const MAX_MULTIPLIER = Object.freeze({
  coinflip: 1.96,
  dice: 49,
  slots: 2500,
  roulette: 36,
  wheel: 10,
  scratch: 500,
  crash: 100,
  mines: 50,
  highlow: 20,
  blackjack: 4,
});
