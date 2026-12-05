import { ledger, monetary, money, PHASE_ICONS, ValidationError } from '@mintora/core';
import { getItem, itemLabel } from '@mintora/core/items/index.js';
import { alert, modal, view } from '@mintora/discord-ui';
import { mention } from './mentions.js';

export { mention };

/** "☁️ Stable · Prices ×1.02" — the economy weather shown in footers. */
export function economyFooter(ctx, extra) {
  const state = monetary.monetarySnapshot();
  const base = ctx.t('common:footer_economy', {
    icon: PHASE_ICONS[state.phase] ?? '☁️',
    phase: ctx.t(`common:phases.${state.phase}`),
    cpi: ctx.f.fixed(state.cpi / 100),
  });
  return extra ? `${base} · ${extra}` : base;
}

/** Display name of a Discord user (server nickname if available). */
export function displayName(ctx, user) {
  const member = ctx.interaction.guild?.members?.cache?.get(user.id);
  return member?.displayName ?? user.globalName ?? user.username ?? user.id;
}

/** Parses an amount option / modal field relative to an available balance. */
export function parseAmountInput(input, available) {
  const amount = money.parseAmount(String(input ?? ''), { available });
  if (!amount || amount <= 0n) throw new ValidationError('errors:invalid_amount');
  return amount;
}

export async function balances(userId) {
  return ledger.getUserBalances(null, userId);
}

/** Lines describing XP / level-up results (appended to many responses). */
export function progressLines(ctx, xpResult) {
  if (!xpResult) return [];
  const lines = [];
  if (xpResult.gained) lines.push(`✨ +${ctx.f.num(xpResult.gained)} XP`);
  for (const rewardEntry of xpResult.rewards ?? []) {
    const parts = [ctx.t('common:level_up', { level: rewardEntry.level })];
    if (rewardEntry.coins > 0n) parts.push(`+${ctx.f.money(rewardEntry.coins)}`);
    if (rewardEntry.crate) parts.push(itemLabel(getItem(rewardEntry.crate), ctx.t));
    if (rewardEntry.title) parts.push(`🏷️ ${ctx.t(`progress:titles.${rewardEntry.title}`)}`);
    lines.push(parts.join(' · '));
  }
  return lines;
}

/** Shared amount modal (deposit / withdraw / custom bet…). */
export function amountModal(ctx, { id, title, label, placeholder, value }) {
  return modal({
    id,
    title,
    fields: [
      {
        id: 'amount',
        label,
        placeholder: placeholder ?? ctx.t('economy:bank.modal_placeholder'),
        max: 20,
        value,
      },
    ],
  });
}

export const success = (_ctx, title, body, options = {}) =>
  view(alert('success', title, body, options), { ephemeral: options.ephemeral ?? false });

export const notice = (_ctx, body, kind = 'info') => view(alert(kind, body), { ephemeral: true });

/** Same context, but custom ids are built for another command's prefix (shared screens). */
export const withPrefix = (ctx, prefix) =>
  ctx.module.prefix === prefix ? ctx : Object.create(ctx, { module: { value: { ...ctx.module, prefix } } });
