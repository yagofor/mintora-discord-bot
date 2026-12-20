import { notifications, users, votes } from '@mintora/core';
import { getItem, itemLabel } from '@mintora/core/items/index.js';
import { button, card, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter } from '../../lib/ui.js';

/**
 * /vote — top.gg vote link, the reward of the next vote, the vote streak and
 * the opt-in reminder DM that arrives whenever a new vote is possible.
 */
export async function voteView(ctx) {
  const { t, f } = ctx;
  const user = await users.getUser(ctx.userId);
  const status = votes.voteStatus(user);
  const reminders = notifications.resolveNotificationPrefs(user?.settings).reminderVote;
  const crate = status.next.crate ? getItem(status.next.crate) : null;
  return view(
    card({
      accent: 'success',
      icon: '🗳️',
      title: t('progress:vote.title'),
      subtitle: t('progress:vote.subtitle'),
      body: [
        [
          t('progress:vote.body'),
          `💰 ${t('progress:vote.reward', {
            coins: f.money(status.next.coins),
            energy: f.num(votes.VOTE_ENERGY),
            xp: f.num(votes.VOTE_XP),
          })}`,
          crate ? `🎁 ${t('progress:vote.crate_next', { crate: itemLabel(crate, t) })}` : null,
        ]
          .filter(Boolean)
          .join('\n'),
        '---',
        [
          status.canVote ? t('progress:vote.ready') : t('progress:vote.next', { when: f.rel(status.nextAt) }),
          status.streak
            ? t('progress:vote.streak', { streak: f.num(status.streak), when: f.rel(status.streakEndsAt) })
            : t('progress:vote.streak_none'),
          `-# ${t('progress:vote.total', { total: f.num(status.total) })} · ${t('progress:vote.weekend')}`,
        ].join('\n'),
      ],
      rows: [
        [
          button({ url: votes.voteUrl(ctx.client?.user?.id), label: t('progress:vote.button'), emoji: '🗳️' }),
          button({
            id: ctx.id('remind'),
            label: t('settings:vote_reminders'),
            emoji: reminders ? '🔔' : '🔕',
            style: reminders ? 'success' : 'secondary',
          }),
          button({ id: ctx.id('refresh'), emoji: '🔄', label: t('common:refresh') }),
        ],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

export default defineCommand({
  name: 'vote',
  module: 'general',
  guards: { economy: false },
  async run(ctx) {
    return ctx.reply(await voteView(ctx));
  },
  components: {
    async remind(ctx) {
      const user = await users.getUser(ctx.userId);
      const current = notifications.resolveNotificationPrefs(user?.settings).reminderVote;
      await votes.setVoteReminders(ctx.userId, !current);
      return ctx.update(await voteView(ctx));
    },
    async refresh(ctx) {
      return ctx.update(await voteView(ctx));
    },
  },
});
