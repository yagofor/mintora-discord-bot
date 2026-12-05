import { TIER_ICONS, TIER_NUMERALS } from '@mintora/core/content/achievements.js';
import { getQuest } from '@mintora/core/content/quests.js';
import { getItem, itemLabel } from '@mintora/core/items/index.js';

/** Localised quest description, e.g. "Work 5 shifts" / "Earn Ⓜ 3,000 at work". */
export function questTitle(ctx, quest) {
  const template = getQuest(quest.questKey);
  const target = template?.money ? ctx.f.money(BigInt(quest.target)) : ctx.f.num(quest.target);
  return ctx.t(`progress:quests.names.${template?.key.replace(/^w_/, '') ?? 'unknown'}`, { target });
}

/** "🥈 Worker II" */
export function achievementLabel(ctx, key, tier) {
  const index = Math.max(0, tier - 1);
  return `${TIER_ICONS[index] ?? '🏅'} ${ctx.t(`progress:achievements.${key}.name`)} ${TIER_NUMERALS[index] ?? ''}`.trim();
}

/** Short reward summary: "Ⓜ 600 · 80 XP · 🎆 150 · 🎁 Rare crate" */
export function rewardSummary(ctx, value = {}) {
  const parts = [];
  if (value.coins) parts.push(ctx.f.money(BigInt(value.coins)));
  if (value.xp) parts.push(`${ctx.f.num(value.xp)} XP`);
  if (value.season) parts.push(`🎆 ${ctx.f.num(value.season)}`);
  if (value.item) parts.push(itemLabel(getItem(value.item), ctx.t));
  if (value.title) parts.push(`🏷️ ${ctx.t(`progress:titles.${value.title}`)}`);
  if (value.badge) parts.push(`📛 ${ctx.t(`progress:badges.${value.badge}`)}`);
  return parts.join(' · ');
}
