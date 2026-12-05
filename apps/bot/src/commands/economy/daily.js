import { users } from '@mintora/core';
import { FEATURE_LEVELS } from '@mintora/core/content/levels.js';
import { claimDaily, claimPeriodic, rewardStatus, STREAK_MILESTONES } from '@mintora/core/economy/rewards.js';
import { getItem, itemLabel } from '@mintora/core/items/index.js';
import { button, card, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter, progressLines } from '../../lib/ui.js';

export function dailyResultView(ctx, result, { ephemeral = false } = {}) {
  const { t, f } = ctx;
  const next = STREAK_MILESTONES.find((entry) => entry.streak > result.streak);
  const lines = [
    t('economy:daily.received', { amount: f.money(result.amount) }),
    t('economy:daily.streak', { streak: result.streak, bonus: f.pct(result.bonus, true) }),
  ];
  if (result.broken) lines.push(t('economy:daily.streak_broken', { previous: result.previousStreak }));
  if (result.freezesUsed) lines.push(t('economy:daily.freeze_used', { count: result.freezesUsed }));
  if (result.milestone) {
    lines.push(
      t('economy:daily.milestone', {
        streak: result.streak,
        multiplier: 1 + result.milestone.bonus,
        crate: itemLabel(getItem(result.milestone.crate), t),
      }),
    );
  }
  const progress = next
    ? `${f.bar(result.streak, next.streak, 10)} ${result.streak}/${next.streak} · ${t('economy:daily.next_milestone', { target: next.streak })}`
    : null;
  return view(
    card({
      accent: 'economy',
      icon: '📅',
      title: t('economy:daily.title'),
      body: [
        lines.join('\n'),
        progress ? `-# ${progress}` : null,
        progressLines(ctx, result.xp).join('\n') || null,
        '---',
        `-# ${t('economy:daily.next', { next: f.rel(result.nextAt), expires: f.ts(result.streakExpiresAt, 'f') })}`,
      ],
      rows: [[button({ id: `rewards:open:${ctx.userId}`, label: t('economy:daily.rewards'), emoji: '🎁' })]],
      footer: economyFooter(ctx),
    }),
    { ephemeral },
  );
}

export async function rewardsView(ctx, { ephemeral = false } = {}) {
  const { t, f } = ctx;
  const user = await users.getUser(ctx.userId);
  const status = await rewardStatus(user);
  const line = (icon, label, at, locked) =>
    `${icon} **${label}** · ${locked ? t('economy:rewards.locked', { level: locked }) : at ? f.rel(at) : t('economy:rewards.ready')}`;
  const monthlyLock = status.monthlyUnlocked ? null : FEATURE_LEVELS.monthly;
  return view(
    card({
      accent: 'economy',
      icon: '🎁',
      title: t('economy:rewards.title'),
      subtitle: t('economy:rewards.subtitle'),
      body: [
        [
          line('📅', t('economy:rewards.daily'), status.daily),
          line('🗓️', t('economy:rewards.weekly'), status.weekly),
          line('🌙', t('economy:rewards.monthly'), status.monthly, monthlyLock),
        ].join('\n'),
        '---',
        t('economy:rewards.streak', {
          streak: status.streak,
          bonus: f.pct(status.nextBonus, true),
          freezes: status.freezes,
        }),
      ],
      rows: [
        [
          button({
            id: `rewards:daily:${ctx.userId}`,
            label: t('economy:rewards.claim_daily'),
            emoji: '📅',
            style: 'success',
            disabled: Boolean(status.daily),
          }),
          button({
            id: `rewards:weekly:${ctx.userId}`,
            label: t('economy:rewards.claim_weekly'),
            emoji: '🗓️',
            style: 'primary',
            disabled: Boolean(status.weekly),
          }),
          button({
            id: `rewards:monthly:${ctx.userId}`,
            label: t('economy:rewards.claim_monthly'),
            emoji: '🌙',
            style: 'primary',
            disabled: Boolean(status.monthly) || Boolean(monthlyLock),
          }),
        ],
      ],
      footer: economyFooter(ctx),
    }),
    { ephemeral },
  );
}

async function claimPeriodicAndShow(ctx, kind) {
  const result = await claimPeriodic({
    userId: ctx.userId,
    kind,
    operationId: ctx.interaction.id,
    guildId: ctx.guildId,
  });
  await ctx.update(await rewardsView(ctx));
  return ctx.followUp(
    view(
      card({
        accent: 'success',
        icon: '🎉',
        title: ctx.t(`economy:rewards.${kind}`),
        body: [
          ctx.t('economy:rewards.claimed', {
            amount: ctx.f.money(result.amount),
            next: ctx.f.rel(result.nextAt),
          }),
          progressLines(ctx, result.xp).join('\n') || null,
        ],
      }),
      { ephemeral: true },
    ),
  );
}

export default [
  defineCommand({
    name: 'daily',
    module: 'economy',
    async run(ctx) {
      const result = await claimDaily({
        userId: ctx.userId,
        operationId: ctx.interaction.id,
        guildId: ctx.guildId,
      });
      return ctx.reply(dailyResultView(ctx, result));
    },
  }),
  defineCommand({
    name: 'rewards',
    module: 'economy',
    async run(ctx) {
      return ctx.reply(await rewardsView(ctx));
    },
    components: {
      async open(ctx) {
        return ctx.reply(await rewardsView(ctx, { ephemeral: true }));
      },
      async daily(ctx) {
        const result = await claimDaily({
          userId: ctx.userId,
          operationId: ctx.interaction.id,
          guildId: ctx.guildId,
        });
        await ctx.update(await rewardsView(ctx));
        return ctx.followUp(dailyResultView(ctx, result, { ephemeral: true }));
      },
      async weekly(ctx) {
        return claimPeriodicAndShow(ctx, 'weekly');
      },
      async monthly(ctx) {
        return claimPeriodicAndShow(ctx, 'monthly');
      },
    },
  }),
];
