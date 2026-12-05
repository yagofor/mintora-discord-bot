import { ledger, money } from '@mintora/core';

/**
 * Amount autocomplete shared by every `o.amount()` option and by item
 * quantity fields: the member sees "All · 12,340 Ⓜ", "Half", "25 %"… with the
 * resolved value, and whatever they type ("1.5k", "hepsi", "%25") is echoed
 * back with the amount it resolves to — or flagged when it cannot be read.
 */

const PRESETS = [
  ['all', 'all'],
  ['half', 'half'],
  ['pct', '25%', 0.25],
  ['pct', '10%', 0.1],
];

/** Available balance for an amount option's `amountSource`. */
export async function amountAvailable(userId, source) {
  if (source === 'none') return null;
  const balances = await ledger.getUserBalances(null, userId);
  return source === 'bank' ? balances.bank : balances.wallet;
}

/**
 * @param {object} ctx autocomplete context
 * @param {{ available: bigint | number | null, format?: (value: bigint) => string }} options
 */
export function amountChoices(ctx, { available, format }) {
  const { t, f } = ctx;
  const show = format ?? ((value) => f.money(value));
  const total = available === null || available === undefined ? null : BigInt(available);
  const typed = String(ctx.focused()?.value ?? '').trim();
  const choices = [];
  if (typed) {
    const parsed = money.parseAmount(typed, { available: total ?? undefined });
    choices.push({
      name: (parsed
        ? `✏️ ${typed} → ${show(parsed)}`
        : `⚠️ ${t('common:amounts.invalid', { input: typed })}`
      ).slice(0, 100),
      value: typed.slice(0, 100),
    });
  }
  if (total && total > 0n) {
    for (const [kind, value, rate] of PRESETS) {
      const amount =
        kind === 'all' ? total : kind === 'half' ? total / 2n : BigInt(Math.floor(Number(total) * rate));
      if (amount <= 0n) continue;
      const label = kind === 'pct' ? `%${Math.round(rate * 100)}` : t(`common:amounts.${kind}`);
      choices.push({ name: `${label} · ${show(amount)}`.slice(0, 100), value });
    }
  }
  return choices.slice(0, 25);
}

/** Item quantity from user input: "all", "half", "25%", "10", "1k" — relative to what is owned. */
export function parseQuantity(input, have) {
  if (input === undefined || input === null || input === '') return have;
  const amount = money.parseAmount(String(input), { available: BigInt(Math.max(0, have)) });
  if (!amount || amount <= 0n || amount > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(amount);
}
