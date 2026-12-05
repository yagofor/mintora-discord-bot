import { randomInt as cryptoRandomInt, randomBytes } from 'node:crypto';

/**
 * Cryptographically secure helpers for anything that affects money.
 * `createRng(seed)` gives a deterministic generator for simulations, tests and
 * provably-fair derived streams.
 */

/** Float in [0, 1). */
export function random() {
  return randomBytes(6).readUIntBE(0, 6) / 2 ** 48;
}

/** Integer in [min, max] inclusive. */
export function randInt(min, max) {
  if (max <= min) return min;
  return cryptoRandomInt(min, max + 1);
}

export const chance = (p) => random() < p;

export function pick(array, rng = random) {
  return array[Math.floor(rng() * array.length)];
}

/**
 * @template T
 * @param {T[]} entries
 * @param {(entry: T) => number} weightOf
 * @param {() => number} [rng]
 * @returns {T}
 */
export function weightedPick(entries, weightOf = (e) => e.weight ?? 1, rng = random) {
  const total = entries.reduce((sum, entry) => sum + Math.max(0, weightOf(entry)), 0);
  if (total <= 0) return entries[0];
  let roll = rng() * total;
  for (const entry of entries) {
    roll -= Math.max(0, weightOf(entry));
    if (roll < 0) return entry;
  }
  return entries[entries.length - 1];
}

/** Fisher–Yates shuffle (returns a new array). */
export function shuffle(array, rng = random) {
  const copy = [...array];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Deterministic mulberry32 generator. */
export function createRng(seed = Date.now()) {
  let a = typeof seed === 'number' ? seed >>> 0 : hashString(String(seed));
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(input) {
  let h = 1779033703 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    h = Math.imul(h ^ input.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return (h ^ (h >>> 16)) >>> 0;
}

/** Normal distribution sample (Box–Muller). */
export function gaussian(rng = random) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export const randRange = (min, max, rng = random) => min + (max - min) * rng();
