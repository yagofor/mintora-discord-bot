import { brand } from '@mintora/config';

const tags = { en: 'en-US', tr: 'tr-TR' };

/** Web formatter (plain text, no Discord markdown). */
export function webFormatter(locale = 'en') {
  const tag = tags[locale] ?? 'en-US';
  const integer = new Intl.NumberFormat(tag, { maximumFractionDigits: 0 });
  const compact = new Intl.NumberFormat(tag, { notation: 'compact', maximumFractionDigits: 1 });
  const decimal = new Intl.NumberFormat(tag, { maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(tag, { style: 'percent', maximumFractionDigits: 2 });
  const date = new Intl.DateTimeFormat(tag, { dateStyle: 'medium', timeStyle: 'short' });
  const relative = new Intl.RelativeTimeFormat(tag, { numeric: 'auto' });
  const axisDay = new Intl.DateTimeFormat(tag, { month: 'short', day: 'numeric' });
  const axisHour = new Intl.DateTimeFormat(tag, { hour: '2-digit', minute: '2-digit' });
  const axisDayHour = new Intl.DateTimeFormat(tag, { month: 'short', day: 'numeric', hour: '2-digit' });
  const symbol = brand().currencySymbol ?? 'Ⓜ';
  const toNumber = (value) => (typeof value === 'bigint' ? Number(value) : Number(value ?? 0));
  return {
    locale,
    num: (value) => integer.format(toNumber(value)),
    dec: (value) => decimal.format(toNumber(value)),
    compact: (value) => compact.format(toNumber(value)),
    money: (value, { short = false } = {}) =>
      `${symbol} ${short ? compact.format(toNumber(value)) : integer.format(toNumber(value))}`,
    pct: (fraction) => percent.format(Number(fraction ?? 0)),
    date: (value) => (value ? date.format(new Date(value)) : '—'),
    /** Short chart axis labels. */
    day: (value) => axisDay.format(new Date(value)),
    hour: (value) => axisHour.format(new Date(value)),
    dayHour: (value) => axisDayHour.format(new Date(value)),
    ago(value) {
      if (!value) return '—';
      const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
      const units = [
        ['year', 31_536_000],
        ['month', 2_592_000],
        ['day', 86_400],
        ['hour', 3_600],
        ['minute', 60],
      ];
      for (const [unit, size] of units)
        if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
      return relative.format(seconds, 'second');
    },
  };
}

/** Converts BigInt values for client components (React props must be serializable). */
export function plain(value) {
  return JSON.parse(
    JSON.stringify(value, (_key, entry) => (typeof entry === 'bigint' ? entry.toString() : entry)),
  );
}

/** News headline for the web (same params as the Discord news card, plain text). */
export function webHeadline(t, f, item, names = {}) {
  const params = { ...(item.params ?? {}) };
  for (const [key, value] of Object.entries(params)) {
    if (key === 'amount' || key === 'prize' || key === 'pool')
      params[key] = f.money(String(value).split('.')[0], { short: true });
    else if (typeof value === 'number')
      params[key] = Math.abs(value) < 100 ? value.toFixed(1) : f.num(Math.round(value));
    else if (key === 'phase' || key === 'from' || key === 'to') params[key] = t(`common:phases.${value}`);
    else if (key === 'user') params[key] = names[value] ?? value;
  }
  const key = item.headlineKey.includes(':') ? item.headlineKey : item.headlineKey.replace('.', ':');
  return stripMarkdown(t(key, params));
}

/** Removes Discord markdown (bold, code, emoji tags) from translated strings. */
export function stripMarkdown(text) {
  return String(text ?? '')
    .replace(/<a?:\w+:\d+>/g, '')
    .replace(/[*_`~]{1,3}/g, '')
    .replace(/^-# /gm, '')
    .trim();
}

/** Adapter so the shared news article builder can format numbers for the web. */
export function articleFormatter(f) {
  return {
    money: (value, options) => f.money(String(value), { short: Boolean(options?.compact) }),
    num: f.num,
    fixed: f.dec,
    pct: (fraction) => f.pct(fraction),
    ts: (date) => f.ago(date),
    rel: (date) => f.ago(date),
  };
}

/** Plain text for the web: no Discord markdown, mentions become a neutral word. */
export const webText = (text, player = '@') => stripMarkdown(String(text ?? '').replace(/<@!?\d+>/g, player));
