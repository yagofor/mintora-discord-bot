import { staff, ValidationError } from '@mintora/core';
import { supportLocale } from '@mintora/core/support/config.js';
import { rerollGiveaway, toggleEntry } from '@mintora/core/support/giveaways.js';
import { alert, formatter, giveawayView, view } from '@mintora/discord-ui';
import { translator } from '@mintora/i18n';
import { defineComponents } from '../framework/define.js';

const i18n = () => ({ t: translator(supportLocale()), f: formatter(supportLocale()) });

/** Giveaway buttons: join / leave for everyone, reroll for staff. */
export default defineComponents({
  prefix: 'giveaway',
  module: 'support',
  guards: { economy: true },
  components: {
    async join(ctx) {
      const booster = Boolean(ctx.interaction.member?.premiumSince);
      const result = await toggleEntry({ giveawayId: ctx.args[0], userId: ctx.userId, booster });
      await ctx.update(giveawayView(i18n(), result.giveaway));
      return ctx.followUp(
        view(
          alert(
            result.entered ? 'success' : 'info',
            ctx.t(result.entered ? 'support:giveaways.joined' : 'support:giveaways.left', {
              weight: booster ? 2 : 1,
            }),
          ),
          { ephemeral: true },
        ),
      );
    },
    async reroll(ctx) {
      if (!(await staff.hasPermission(ctx.userId, 'events.manage')))
        throw new ValidationError('common:staff_only');
      const { giveaway, winners } = await rerollGiveaway({ giveawayId: ctx.args[0] });
      await ctx.update(giveawayView(i18n(), giveaway));
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('support:giveaways.rerolled', {
              users: winners.map((entry) => `<@${entry.userId}>`).join(', ') || '—',
            }),
          ),
          { mentions: { users: winners.map((entry) => entry.userId) } },
        ),
      );
    },
  },
});
