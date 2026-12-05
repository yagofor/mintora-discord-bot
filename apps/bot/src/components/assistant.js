import { ValidationError } from '@mintora/core';
import { view } from '@mintora/discord-ui';
import { answerCard, docById } from '../assistant/answer.js';
import { ensureIndex, i18nFor } from '../assistant/index.js';
import { defineComponents } from '../framework/define.js';

/** "Related answers" menu under an assistant reply: shows the picked answer privately. */
export default defineComponents({
  prefix: 'assistant',
  module: 'general',
  components: {
    async pick(ctx) {
      ensureIndex(ctx.client.registry.commands);
      const doc = docById(ctx.values[0]);
      if (!doc) throw new ValidationError('support:errors.not_found');
      const i18n = i18nFor(ctx.locale);
      return ctx.reply(
        view(
          await answerCard(i18n, {
            results: [{ doc, score: 1 }],
            commands: ctx.client.registry.commands,
            ephemeral: true,
          }),
          { ephemeral: true },
        ),
      );
    },
  },
});
