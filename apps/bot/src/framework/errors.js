import { audit, createLogger, isAppError } from '@mintora/core';
import { alert, view } from '@mintora/discord-ui';
import { customAlphabet } from 'nanoid';

const reference = customAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 8);
const log = createLogger('bot');

/** Formats AppError variables for display (money, dates…). */
export function formatVars(ctx, vars = {}) {
  const result = { bot: ctx.brand.botName };
  for (const [key, value] of Object.entries(vars)) {
    if (typeof value === 'bigint') result[key] = ctx.f.money(value);
    else if (value instanceof Date) result[key] = ctx.f.rel(value);
    else result[key] = value;
  }
  return result;
}

/** Converts any error into a user-facing ephemeral view. */
export async function errorView(ctx, error) {
  if (error?.render) return error.render(ctx);
  if (isAppError(error)) {
    const key = error.key.includes(':') ? error.key : error.key.replace(/^(\w+)\./, '$1:');
    const level = error.level === 'warning' ? 'warning' : 'error';
    const title = ctx.t(level === 'warning' ? 'common:warning_title' : 'common:error_title');
    return view(alert(level, title, ctx.t(key, formatVars(ctx, error.vars))), { ephemeral: true });
  }
  const ref = reference();
  log.error({ err: error, ref, user: ctx.userId, guild: ctx.guildId }, 'interaction failed');
  await audit.logError(null, {
    source: 'bot',
    error,
    reference: ref,
    context: {
      user: ctx.userId,
      guild: ctx.guildId,
      command: ctx.interaction.commandName ?? null,
      customId: ctx.interaction.customId ?? null,
    },
  });
  return view(
    alert('error', ctx.t('common:error_title'), ctx.t('common:unexpected_error', { reference: ref })),
    {
      ephemeral: true,
    },
  );
}

/** Sends an error response using whatever response method is still available. */
export async function sendError(ctx, error) {
  try {
    const payload = await errorView(ctx, error);
    const interaction = ctx.interaction;
    if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
    else await interaction.reply(payload);
  } catch (sendFailure) {
    if (sendFailure?.code !== 10062 && sendFailure?.code !== 40060) {
      log.warn({ err: sendFailure }, 'failed to send error response');
    }
  }
}
