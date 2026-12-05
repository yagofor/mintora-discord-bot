/** BigInt helpers for whole-coin amounts. */

export const ZERO = 0n;

/** Converts number | string | bigint to bigint (truncates fractions). */
export function toBig(value) {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'string') return BigInt(value.split('.')[0] || '0');
  if (!Number.isFinite(value)) return 0n;
  return BigInt(Math.trunc(value));
}

export const minBig = (...values) => values.reduce((a, b) => (b < a ? b : a));
export const maxBig = (...values) => values.reduce((a, b) => (b > a ? b : a));
export const clampBig = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);
export const absBig = (value) => (value < 0n ? -value : value);

/**
 * amount × rate, floored, without losing precision on large amounts.
 * @param {bigint} amount
 * @param {number} rate
 */
export function mulRate(amount, rate) {
  if (!rate || amount === 0n) return 0n;
  const scaled = BigInt(Math.round(rate * 1e9));
  return (amount * scaled) / 1_000_000_000n;
}

/** Ratio of two bigints as a float. */
export function ratio(a, b) {
  if (b === 0n) return 0;
  return Number((a * 1_000_000n) / b) / 1_000_000;
}

/** Rounds to 3 significant digits so dynamic prices look tidy (1234 → 1230). */
export function niceRound(value) {
  const n = Math.max(0, Number(value));
  if (n < 100) return Math.max(1, Math.round(n));
  const digits = Math.floor(Math.log10(n)) + 1;
  const factor = 10 ** (digits - 3);
  return Math.round(n / factor) * factor;
}

const SUFFIXES = { k: 1_000n, m: 1_000_000n, b: 1_000_000_000n, t: 1_000_000_000_000n };
const ALL_WORDS = new Set([
  'all',
  'max',
  'hepsi',
  'tümü',
  'tum',
  'tamamı',
  'alles',
  'todo',
  'tout',
  'tudo',
  'всё',
  'все',
]);
const HALF_WORDS = new Set([
  'half',
  'yarı',
  'yari',
  'yarım',
  'yarısı',
  'hälfte',
  'mitad',
  'moitié',
  'metade',
  'половина',
  'половину',
]);

/**
 * Parses user friendly amounts: "1500", "1,5k", "2.5m", "all", "half", "25%".
 * @param {string | number | bigint} input
 * @param {{ available?: bigint }} [context] used by all / half / percentages
 * @returns {bigint | null}
 */
export function parseAmount(input, { available } = {}) {
  if (typeof input === 'bigint') return input > 0n ? input : null;
  if (typeof input === 'number') return input > 0 ? toBig(input) : null;
  if (typeof input !== 'string') return null;
  const raw = input.trim().toLowerCase().replace(/\s+/g, '');
  if (!raw) return null;
  if (ALL_WORDS.has(raw)) return available && available > 0n ? available : null;
  if (HALF_WORDS.has(raw)) return available && available > 1n ? available / 2n : null;
  // "25%" and the Turkish style "%25"
  const pct = raw.match(/^(\d+(?:[.,]\d+)?)%$/) ?? raw.match(/^%(\d+(?:[.,]\d+)?)$/);
  if (pct) {
    if (!available) return null;
    const value = Number(pct[1].replace(',', '.'));
    if (!(value > 0 && value <= 100)) return null;
    const result = mulRate(available, value / 100);
    return result > 0n ? result : null;
  }
  const match = raw.match(/^(\d+(?:[.,]\d+)*)([kmbt])?$/);
  if (!match) return null;
  let numeric = match[1];
  const suffix = match[2];
  if (suffix) {
    numeric = numeric.replace(',', '.');
    const [whole, frac = ''] = numeric.split('.');
    const multiplier = SUFFIXES[suffix];
    const fracDigits = frac.slice(0, 6);
    const value =
      BigInt(whole || '0') * multiplier +
      (fracDigits ? (BigInt(fracDigits) * multiplier) / 10n ** BigInt(fracDigits.length) : 0n);
    return value > 0n ? value : null;
  }
  // Thousands separators: "1,500" "1.500" "1 500"
  const digitsOnly = numeric.replace(/[.,]/g, '');
  if (!/^\d+$/.test(digitsOnly)) return null;
  const value = BigInt(digitsOnly);
  return value > 0n ? value : null;
}

/** JSON-safe serializer for objects containing bigint values. */
export function jsonSafe(value) {
  return JSON.parse(JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v)));
}
