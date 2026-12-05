import { users } from '@mintora/core';
import { claimTutorial, tutorialStatus } from '@mintora/core/economy/tutorial.js';
import { alert, button, card, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter, mention, progressLines } from '../../lib/ui.js';

export async function startView(ctx) {
  const { t, f } = ctx;
  const user = await users.getUser(ctx.userId);
  const status = await tutorialStatus(user);
  const lines = status.steps.map(
    (step, index) =>
      `${step.done ? '✅' : '⬜'} **${index + 1}.** ${t(`start:steps.${step.key}`)} — ${mention(step.command)}`,
  );
  return view(
    card({
      accent: 'brand',
      icon: '🧭',
      title: t('start:title', { bot: ctx.brand.botName }),
      subtitle: t('start:subtitle'),
      body: [
        t('start:intro', { currency: ctx.brand.currencyName }),
        '---',
        lines.join('\n'),
        `${f.bar(status.completed, status.steps.length, 10)} ${status.completed}/${status.steps.length}`,
        status.claimed ? `✅ ${t('start:claimed')}` : `🎁 ${t('start:reward_hint')}`,
      ],
      rows: [
        [
          button({
            id: ctx.id('claim'),
            label: t('start:claim'),
            emoji: '🎁',
            style: 'success',
            disabled: !status.allDone || status.claimed,
          }),
          button({ id: ctx.id('refresh'), emoji: '🔄' }),
        ],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

export default defineCommand({
  name: 'start',
  module: 'general',
  guards: { economy: false },
  async run(ctx) {
    return ctx.reply(await startView(ctx));
  },
  components: {
    async refresh(ctx) {
      return ctx.update(await startView(ctx));
    },
    async claim(ctx) {
      const result = await claimTutorial({ userId: ctx.userId, operationId: ctx.interaction.id });
      await ctx.update(await startView(ctx));
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('start:done_title'),
            [
              ctx.t('start:done', { amount: ctx.f.money(result.amount) }),
              ...progressLines(ctx, result.xp),
            ].join('\n'),
          ),
          { ephemeral: true },
        ),
      );
    },
  },
});
