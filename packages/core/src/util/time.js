import { getEnv } from '@mintora/config';

export const SECOND = 1_000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const WEEK = 7 * DAY;

const formatters = new Map();
function partsFormatter(timeZone) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

export const defaultTz = () => getEnv().TIMEZONE;

/** Calendar parts of `date` in a time zone. */
export function zonedParts(date = new Date(), timeZone = defaultTz()) {
  const parts = Object.fromEntries(
    partsFormatter(timeZone)
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

/** Offset (ms) between the zone's wall clock and UTC at `date`. */
function zoneOffset(date, timeZone) {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** UTC instant for a wall-clock time in `timeZone`. */
export function zonedTimeToUtc(year, month, day, hour = 0, minute = 0, timeZone = defaultTz()) {
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute));
  const offset = zoneOffset(guess, timeZone);
  const result = new Date(guess.getTime() - offset);
  const second = zoneOffset(result, timeZone);
  return second === offset ? result : new Date(guess.getTime() - second);
}

const pad = (n) => String(n).padStart(2, '0');

/** "2026-11-07" in the configured time zone. */
export function dayKey(date = new Date(), timeZone = defaultTz()) {
  const p = zonedParts(date, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** ISO week key, e.g. "2026-W45". */
export function weekKey(date = new Date(), timeZone = defaultTz()) {
  const p = zonedParts(date, timeZone);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / DAY + 1) / 7);
  return `${d.getUTCFullYear()}-W${pad(week)}`;
}

/** "2026-11" month key. */
export function monthKey(date = new Date(), timeZone = defaultTz()) {
  const p = zonedParts(date, timeZone);
  return `${p.year}-${pad(p.month)}`;
}

/** Next local midnight after `date`. */
export function nextDayStart(date = new Date(), timeZone = defaultTz()) {
  const p = zonedParts(date, timeZone);
  const tomorrow = new Date(Date.UTC(p.year, p.month - 1, p.day + 1));
  return zonedTimeToUtc(
    tomorrow.getUTCFullYear(),
    tomorrow.getUTCMonth() + 1,
    tomorrow.getUTCDate(),
    0,
    0,
    timeZone,
  );
}

/** Start of the current local day. */
export function dayStart(date = new Date(), timeZone = defaultTz()) {
  const p = zonedParts(date, timeZone);
  return zonedTimeToUtc(p.year, p.month, p.day, 0, 0, timeZone);
}

/** Next Monday 00:00 local. */
export function nextWeekStart(date = new Date(), timeZone = defaultTz()) {
  const p = zonedParts(date, timeZone);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day));
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + (8 - dow));
  return zonedTimeToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 0, 0, timeZone);
}

export const startOfHour = (date = new Date()) => {
  const d = new Date(date);
  d.setUTCMinutes(0, 0, 0);
  return d;
};

export const addMs = (date, ms) => new Date(new Date(date).getTime() + ms);

/** Discord snowflake → creation date. */
export function snowflakeDate(id) {
  try {
    return new Date(Number((BigInt(id) >> 22n) + 1420070400000n));
  } catch {
    return null;
  }
}

/** Parses "30m", "2h", "7d", "1w" to milliseconds. Returns null for permanent / invalid. */
export function parseDuration(input) {
  if (!input) return null;
  const raw = String(input).trim().toLowerCase();
  if (['perm', 'permanent', 'kalıcı', 'kalici', 'forever', '0'].includes(raw)) return null;
  const regex = /(\d+)\s*(s|sn|m|dk|h|sa|d|g|w|h?f)/g;
  let total = 0;
  let matched = false;
  for (const match of raw.matchAll(regex)) {
    matched = true;
    const value = Number(match[1]);
    const unit = match[2];
    const factor =
      unit === 's' || unit === 'sn'
        ? SECOND
        : unit === 'm' || unit === 'dk'
          ? MINUTE
          : unit === 'h' || unit === 'sa'
            ? HOUR
            : unit === 'd' || unit === 'g'
              ? DAY
              : WEEK;
    total += value * factor;
  }
  return matched && total > 0 ? total : null;
}
