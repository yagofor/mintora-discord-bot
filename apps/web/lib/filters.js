import { money } from '@mintora/core';

const SNOWFLAKE = /^\d{5,22}$/;
const TYPE = /^[a-z0-9_.:-]{1,64}$/i;

function date(value, endOfDay = false) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const parsed = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00'}Z`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/** Validated ledger explorer filters from search params (page + CSV export). */
export function transactionFilters(params = {}) {
  const userId = SNOWFLAKE.test(params.user ?? '') ? params.user : undefined;
  const type = TYPE.test(params.type ?? '') ? params.type : undefined;
  const minAmount = params.min ? (money.parseAmount(params.min) ?? undefined) : undefined;
  return { userId, type, minAmount, since: date(params.from), until: date(params.to, true) };
}

/** Positive page number from a search param. */
export const pageOf = (value) => Math.max(1, Math.min(10_000, Number.parseInt(value ?? '1', 10) || 1));

/** Query string helper that keeps the current filters. */
export function withParams(base, params, patch = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...params, ...patch }))
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  const text = query.toString();
  return text ? `${base}?${text}` : base;
}
