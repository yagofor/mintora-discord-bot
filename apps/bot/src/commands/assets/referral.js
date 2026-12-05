import { referralOverview, useReferralCode } from '@mintora/core/assets/referral.js';
import { alert, button, card, modal, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';

export async function referralView(ctx) {
  const { t, f } = ctx;
  const data = await referralOverview(ctx.userId);
  return view(
    card({
      accent: 'social',
      icon: '🤝',
      title: t('assets:referral.title'),
      subtitle: t('assets:referral.subtitle'),
      body: [
        `# \`${data.code}\``,
        t('assets:referral.how', { reward: f.money(data.reward), level: 5 }),
        {
          fields: [
            [t('assets:referral.invited'), f.num(data.invited)],
            [t('assets:referral.rewarded'), f.num(data.rewarded)],
            data.referredBy ? [t('assets:referral.invited_by'), `<@${data.referredBy}>`] : null,
          ],
          inline: true,
        },
        `-# ${t('assets:referral.rules')}`,
      ],
      rows: data.canUseCode
        ? [[button({ id: ctx.id('enter'), label: t('assets:referral.enter'), emoji: '🎟️', style: 'primary' })]]
        : [],
    }),
    { ephemeral: true, mentions: { users: [] } },
  );
}

export default defineCommand({
  name: 'referral',
  module: 'general',
  guards: { economy: true },
  async run(ctx) {
    return ctx.reply(await referralView(ctx));
  },
  components: {
    async enter(ctx) {
      return ctx.showModal(
        modal({
          id: ctx.id('code'),
          title: ctx.t('assets:referral.enter'),
          fields: [
            {
              id: 'code',
              label: ctx.t('assets:referral.code_label'),
              placeholder: 'ABCD2345',
              min: 4,
              max: 12,
            },
          ],
        }),
      );
    },
  },
  modals: {
    async code(ctx) {
      const { referrer } = await useReferralCode({ userId: ctx.userId, referralCode: ctx.field('code') });
      await ctx.update(await referralView(ctx));
      return ctx.followUp(
        view(alert('success', ctx.t('assets:referral.linked', { user: `<@${referrer.id}>` })), {
          ephemeral: true,
          mentions: { users: [] },
        }),
      );
    },
  },
});
