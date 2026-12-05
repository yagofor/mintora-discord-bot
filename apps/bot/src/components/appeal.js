import { bans, staff } from '@mintora/core';
import { alert, card, modal, view } from '@mintora/discord-ui';
import { defineComponents } from '../framework/define.js';

/**
 * Ban appeals: the button lives in the ban DM (works while banned), staff
 * decide with buttons posted in the appeals channel.
 */
export default defineComponents({
  prefix: 'appeal',
  module: 'admin',
  guards: { economy: false, allowDuringMaintenance: true },
  componentGuards: {
    open: { allowWhenBanned: true },
    submit: { allowWhenBanned: true },
  },
  components: {
    async open(ctx) {
      const banId = ctx.args[0];
      return ctx.showModal(
        modal({
          id: `appeal:submit:${ctx.userId}:${banId}`,
          title: ctx.t('moderation:appeal_modal.title', { id: banId }),
          fields: [
            {
              id: 'text',
              label: ctx.t('moderation:appeal_modal.label'),
              placeholder: ctx.t('moderation:appeal_modal.placeholder'),
              style: 'paragraph',
              min: 20,
              max: 2000,
            },
          ],
        }),
      );
    },
    async accept(ctx) {
      return decide(ctx, true);
    },
    async reject(ctx) {
      return decide(ctx, false);
    },
  },
  modals: {
    async submit(ctx) {
      await bans.createAppeal({ userId: ctx.userId, banId: ctx.args[0], text: ctx.field('text') });
      return ctx.reply(view(alert('success', ctx.t('moderation:appeal_sent')), { ephemeral: true }));
    },
  },
});

async function decide(ctx, accept) {
  await staff.requirePermission(ctx.userId, 'users.ban');
  const appeal = await bans.decideAppeal({ appealId: ctx.args[0], accept, moderatorId: ctx.userId });
  return ctx.update(
    view(
      card({
        accent: accept ? 'success' : 'danger',
        icon: accept ? '✅' : '❌',
        title: ctx.t('moderation:staff.appeal_title'),
        body: [
          `<@${appeal.userId}>`,
          ctx.t('moderation:staff.decided', {
            decision: ctx.t(accept ? 'moderation:staff.accept' : 'moderation:staff.reject'),
            moderator: `<@${ctx.userId}>`,
          }),
        ],
      }),
    ),
  );
}
