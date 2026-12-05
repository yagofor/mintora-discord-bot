import { monetarySnapshot } from '../monetary/index.js';
import { setting } from '../settings/index.js';
import { mulRate } from '../util/money.js';

/**
 * Tax rules. Brackets are defined in real terms and indexed to the CPI so
 * inflation never silently pushes players into higher brackets.
 */

const cpiFactor = () => monetarySnapshot().cpi / 100;

/** Progressive income tax rate for a player's net worth. */
export function incomeTaxRate(netWorth) {
  const brackets = setting('taxes').income;
  const realWorth = Number(netWorth ?? 0n) / cpiFactor();
  let rate = 0;
  for (const [threshold, bracketRate] of brackets) if (realWorth >= threshold) rate = bracketRate;
  return rate;
}

export const incomeTax = (gross, netWorth) => mulRate(gross, incomeTaxRate(netWorth));

/** Transfer tax rate: higher for brand-new players (anti alt-farming). */
export function transferTaxRate(user, now = new Date()) {
  const cfg = setting('taxes');
  const days = (now - user.createdAt) / 86_400_000;
  return days < cfg.newAccountDays ? cfg.transferNewAccount : cfg.transfer;
}

export const transferTax = (amount, user) => mulRate(amount, transferTaxRate(user));

export const vatRate = () => setting('taxes').vat;

/** VAT contained in a gross (VAT-inclusive) price. */
export function vatIncluded(gross) {
  const rate = vatRate();
  return gross - (gross * 10_000n) / BigInt(Math.round((1 + rate) * 10_000));
}

export const capitalGainsTax = (profit) =>
  profit > 0n ? mulRate(profit, setting('taxes').capitalGains) : 0n;

export const marketFee = (gross) => mulRate(gross, setting('taxes').marketFee);

/**
 * Ledger legs collecting `amount` of tax from `from` into the treasury and
 * burning the configured share of it.
 */
export function taxLegs(from, amount, type, meta = {}) {
  if (amount <= 0n) return [];
  const burned = mulRate(amount, setting('taxes').burnShare);
  const legs = [{ from, to: { system: 'treasury' }, amount, type, meta }];
  if (burned > 0n)
    legs.push({ from: { system: 'treasury' }, to: null, amount: burned, type: 'burn_tax', meta });
  return legs;
}

/** Summary used by `/tax` and the panel. */
export function taxTable() {
  const cfg = setting('taxes');
  const factor = cpiFactor();
  return {
    transfer: cfg.transfer,
    transferNewAccount: cfg.transferNewAccount,
    newAccountDays: cfg.newAccountDays,
    income: cfg.income.map(([threshold, rate]) => ({
      threshold: BigInt(Math.round(threshold * factor)),
      rate,
    })),
    vat: cfg.vat,
    capitalGains: cfg.capitalGains,
    marketFee: cfg.marketFee,
    wealth: { ...cfg.wealth, minThreshold: BigInt(Math.round(cfg.wealth.minThreshold * factor)) },
    property: cfg.property,
    burnShare: cfg.burnShare,
  };
}
