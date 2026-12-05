import { brand } from '@mintora/config';
import { intlLocale, t } from '@mintora/i18n';

const cache = new Map();

const toNumberish = (value) => (typeof value === 'bigint' ? value : Number(value ?? 0));

/**
 * Locale-aware formatting helpers. One instance per locale is cached.
 * @param {string} locale
 */
export function formatter(locale) {
  if (cache.has(locale)) return cache.get(locale);
  const tag = intlLocale(locale);
  const integer = new Intl.NumberFormat(tag, { maximumFractionDigits: 0 });
  const decimal = new Intl.NumberFormat(tag, { maximumFractionDigits: 2, minimumFractionDigits: 0 });
  const fixed2 = new Intl.NumberFormat(tag, { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  const compactFmt = new Intl.NumberFormat(tag, { notation: 'compact', maximumFractionDigits: 1 });
  const percent = new Intl.NumberFormat(tag, { style: 'percent', maximumFractionDigits: 2 });
  const percentShort = new Intl.NumberFormat(tag, { style: 'percent', maximumFractionDigits: 1 });

  const f = {
    locale,
    /** 1,234,567 */
    num: (value) => integer.format(toNumberish(value)),
    /** 12.34 */
    dec: (value) => decimal.format(Number(value ?? 0)),
    fixed: (value) => fixed2.format(Number(value ?? 0)),
    /** 1.2M */
    compact: (value) => compactFmt.format(toNumberish(value)),
    /** Ⓜ 1,234 (compact above 10M when `compact` is "auto") */
    money(value, { compact = false, sign = false, bold = false } = {}) {
      const n = toNumberish(value);
      const abs = typeof n === 'bigint' ? (n < 0n ? -n : n) : Math.abs(n);
      const big = typeof abs === 'bigint' ? abs >= 10_000_000n : abs >= 10_000_000;
      const body =
        compact === true || (compact === 'auto' && big) ? compactFmt.format(abs) : integer.format(abs);
      const negative = typeof n === 'bigint' ? n < 0n : n < 0;
      const prefix = negative ? '−' : sign ? '+' : '';
      const text = `${brand().currencyEmoji} ${prefix}${body}`;
      return bold ? `**${text}**` : text;
    },
    /** 0.0523 → 5.23 % */
    pct: (fraction, short = false) => (short ? percentShort : percent).format(Number(fraction ?? 0)),
    /** Coloured change indicator: 📈 +2.1 % / 📉 −0.4 % */
    delta(fraction, { icons = true } = {}) {
      const value = Number(fraction ?? 0);
      const sign = value > 0 ? '+' : value < 0 ? '−' : '±';
      const icon = !icons ? '' : value > 0.0001 ? '📈 ' : value < -0.0001 ? '📉 ' : '➖ ';
      return `${icon}${sign}${percent.format(Math.abs(value))}`;
    },
    /** ▰▰▰▰▱▱▱▱▱▱ */
    bar(value, max, size = 10) {
      const ratio = max > 0 ? Math.max(0, Math.min(1, Number(value) / Number(max))) : 0;
      const filled = Math.round(ratio * size);
      return `${'▰'.repeat(filled)}${'▱'.repeat(size - filled)}`;
    },
    /** Discord timestamp (auto-localised by the client). */
    ts(date, style = 'f') {
      const time = date instanceof Date ? date.getTime() : Number(date);
      return `<t:${Math.floor(time / 1000)}:${style}>`;
    },
    rel(date) {
      return f.ts(date, 'R');
    },
    /** 2d 3h 15m */
    duration(ms, { parts = 2 } = {}) {
      let remaining = Math.max(0, Math.round(Number(ms) / 1000));
      const units = [
        ['d', 86_400],
        ['h', 3_600],
        ['m', 60],
        ['s', 1],
      ];
      const out = [];
      for (const [unit, seconds] of units) {
        if (remaining >= seconds || (unit === 's' && out.length === 0)) {
          const amount = Math.floor(remaining / seconds);
          remaining -= amount * seconds;
          out.push(`${amount}${t(locale, `common:units.${unit}`)}`);
        }
        if (out.length >= parts) break;
      }
      return out.join(' ');
    },
    /** Ordinal-ish rank: #1 🥇 */
    rank(position) {
      return position === 1 ? '🥇' : position === 2 ? '🥈' : position === 3 ? '🥉' : `\`#${position}\``;
    },
  };
  cache.set(locale, f);
  return f;
}

/** Escapes Discord markdown in user supplied text. */
export function escapeMarkdown(text) {
  return String(text ?? '').replace(/([\\*_~`|>#-])/g, '\\$1');
}

/** Truncates to a maximum length with an ellipsis. */
export function truncate(text, max) {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, Math.max(0, max - 1))}…` : value;
}
