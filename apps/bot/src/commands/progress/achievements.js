import { ACHIEVEMENT_CATEGORIES, TIER_ICONS, TIER_NUMERALS } from '@mintora/core/content/achievements.js';
import { achievementBoard } from '@mintora/core/progression/achievements.js';
import { card, tabsRow, view } from '@mintora/discord-ui';
import { defineCommand, o } from '../../framework/define.js';

const CATEGORY_ICONS = { career: '💼', finance: '🏦', casino: '🎰', crime: '🦹', progress: '⭐' };
const MONEY_STATS = new Set([
  'earned_work',
  'market_income',
  'dividends',
  'interest_earned',
  'taxes_paid',
  'sent',
  'biggest_win',
]);

function familyLine(ctx, family) {
  const { t, f } = ctx;
  const fmt = (value) => (MONEY_STATS.has(family.stat) ? f.money(BigInt(Math.round(value))) : f.num(value));
  const medal = family.tier > 0 ? `${TIER_ICONS[family.tier - 1]} ${TIER_NUMERALS[family.tier - 1]}` : '▫️';
  const maxed = family.tier >= family.maxTier;
  const progress = maxed
    ? `💎 ${t('progress:achievements.completed')}`
    : `${f.bar(family.value - family.previous, family.next - family.previous, 8)} ${fmt(family.value)} / ${fmt(family.next)}`;
  return `${family.icon} **${t(`progress:achievements.${family.key}.name`)}** · ${medal} (${family.tier}/${family.maxTier})\n-# ${t(`progress:achievements.${family.key}.desc`)} · ${progress}`;
}

export async function achievementsView(ctx, category = 'career') {
  const { t } = ctx;
  const board = await achievementBoard(ctx.userId);
  const active = ACHIEVEMENT_CATEGORIES.includes(category) ? category : 'career';
  const families = board.families.filter((family) => family.category === active);
  return view(
    card({
      accent: 'level',
      icon: '🏆',
      title: t('progress:achievements.title'),
      subtitle: t('progress:achievements.subtitle', { unlocked: board.unlocked, total: board.total }),
      body: [
        families.map((family) => familyLine(ctx, family)).join('\n'),
        `-# ${t('progress:achievements.hint')}`,
      ],
      rows: [
        tabsRow(
          ACHIEVEMENT_CATEGORIES.map((key) => ({
            key,
            label: t(`progress:achievements.categories.${key}`),
            emoji: CATEGORY_ICONS[key],
          })),
          active,
          (key) => ctx.id('cat', key),
        ),
      ],
    }),
  );
}

export default defineCommand({
  name: 'achievements',
  module: 'progress',
  options: [o.string('category', { choices: [...ACHIEVEMENT_CATEGORIES] })],
  async run(ctx) {
    return ctx.reply(await achievementsView(ctx, ctx.str('category') ?? 'career'));
  },
  components: {
    async cat(ctx) {
      return ctx.update(await achievementsView(ctx, ctx.args[0]));
    },
  },
});
