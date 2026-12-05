import { claimQuests, questBoard, rerollQuest } from '@mintora/core/progression/quests.js';
import { alert, button, card, select, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { questTitle, rewardSummary } from '../../lib/progress.js';
import { economyFooter, progressLines } from '../../lib/ui.js';

function questLine(ctx, quest) {
  const { f } = ctx;
  const done = Boolean(quest.completedAt);
  const icon = quest.claimedAt ? '☑️' : done ? '✅' : '▫️';
  const progress = done
    ? ''
    : `\n-# ${f.bar(quest.progress, quest.target, 10)} ${f.num(quest.progress)} / ${f.num(quest.target)}`;
  return `${icon} **${questTitle(ctx, quest)}**\n-# 🎁 ${rewardSummary(ctx, quest.reward)}${progress}`;
}

export async function questsView(ctx) {
  const { t, f } = ctx;
  const board = await questBoard(ctx.userId);
  const rerollable = [
    ...(board.rerolls.daily ? board.daily : []),
    ...(board.rerolls.weekly ? board.weekly : []),
  ].filter((quest) => !quest.completedAt);
  const body = [
    `**${t('progress:quests.daily')}** · ${t('progress:quests.resets', { when: f.rel(board.resets.daily) })}`,
    board.daily.map((quest) => questLine(ctx, quest)).join('\n'),
    '---',
    `**${t('progress:quests.weekly')}** · ${t('progress:quests.resets', { when: f.rel(board.resets.weekly) })}`,
    board.weekly.map((quest) => questLine(ctx, quest)).join('\n'),
  ];
  if (board.older.length) body.push('---', `🕰️ ${t('progress:quests.older', { count: board.older.length })}`);
  const rows = [
    [
      button({
        id: ctx.id('claim'),
        label: board.claimable
          ? t('progress:quests.claim_count', { count: board.claimable })
          : t('progress:quests.claim_all'),
        emoji: '🎁',
        style: 'success',
        disabled: board.claimable === 0,
      }),
      button({ id: ctx.id('refresh'), emoji: '🔄', label: t('common:refresh') }),
    ],
  ];
  if (rerollable.length) {
    rows.push([
      select({
        id: ctx.id('reroll'),
        placeholder: t('progress:quests.reroll_placeholder'),
        options: rerollable.map((quest) => ({
          label: questTitle(ctx, quest).replace(/\*\*/g, '').slice(0, 100),
          description: t(quest.period === 'daily' ? 'progress:quests.daily' : 'progress:quests.weekly'),
          value: String(quest.id),
          emoji: '🎲',
        })),
      }),
    ]);
  }
  return view(
    card({
      accent: 'quest',
      icon: '📜',
      title: t('progress:quests.title'),
      subtitle: t('progress:quests.subtitle'),
      body,
      rows,
      footer: economyFooter(ctx, t('progress:quests.reroll_hint')),
    }),
  );
}

export default defineCommand({
  name: 'quests',
  module: 'progress',
  async run(ctx) {
    return ctx.reply(await questsView(ctx));
  },
  components: {
    async refresh(ctx) {
      return ctx.update(await questsView(ctx));
    },
    async claim(ctx) {
      const result = await claimQuests({ userId: ctx.userId, operationId: ctx.interaction.id });
      const summary = [claimSummary(ctx, result), ...progressLines(ctx, result.xp)].filter(Boolean);
      // the claim button also appears on progress notices (ephemeral): update in place there
      await ctx.update(await questsView(ctx));
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('progress:quests.claimed_title', { count: result.count }),
            summary.join('\n'),
          ),
          { ephemeral: true },
        ),
      );
    },
    async reroll(ctx) {
      await rerollQuest({ userId: ctx.userId, questId: ctx.values[0] });
      return ctx.update(await questsView(ctx));
    },
  },
});

function claimSummary(ctx, result) {
  const items = result.items.length ? ` · ${result.items.length}× 🎁` : '';
  return `${rewardSummary(ctx, { coins: result.coins, season: result.season })}${items}`;
}
