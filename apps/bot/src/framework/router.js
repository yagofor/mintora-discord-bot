import { createLogger, guilds, logs, users } from '@mintora/core';
import { alert, parseCid, view } from '@mintora/discord-ui';
import { fromDiscordLocale, normalizeLocale, t } from '@mintora/i18n';
import { amountAvailable, amountChoices } from '../lib/amounts.js';
import { Context } from './context.js';
import { sendError } from './errors.js';
import { runGuards } from './guards.js';

const log = createLogger('router');

async function buildContext(interaction, module, parsed) {
  const user = await users.ensureUser(interaction.user, { locale: fromDiscordLocale(interaction.locale) });
  const guildConfig = interaction.guildId ? await guilds.getGuildConfig(interaction.guildId) : null;
  const locale = normalizeLocale(user.locale || guildConfig?.locale || interaction.locale);
  if (interaction.guildId) guilds.trackGuildUser(interaction.guildId, interaction.user.id);
  return new Context(interaction, { user, locale, guildConfig, module, parsed });
}

function summarizeOptions(interaction) {
  const out = {};
  const walk = (options = []) => {
    for (const option of options) {
      if (option.options) {
        out._sub = out._sub ? `${out._sub} ${option.name}` : option.name;
        walk(option.options);
      } else out[option.name] = typeof option.value === 'string' ? option.value.slice(0, 100) : option.value;
    }
  };
  walk(interaction.options?.data);
  return out;
}

/**
 * Creates the interactionCreate handler.
 * @param {Awaited<ReturnType<import('./registry.js').loadRegistry>>} registry
 */
export function createRouter(registry) {
  async function handleCommand(interaction) {
    const command = registry.commands.get(interaction.commandName);
    if (!command) return;
    const ctx = await buildContext(interaction, command);
    let success = true;
    let errorMessage = null;
    try {
      await runGuards(ctx, command.guards, command.module);
      for (const hook of registry.hooks.beforeCommand) await hook(ctx, command).catch(() => {});
      await command.run(ctx);
      for (const hook of registry.hooks.afterCommand) await hook(ctx, command).catch(() => {});
    } catch (error) {
      success = false;
      errorMessage = error?.key ?? error?.message;
      await sendError(ctx, error);
    } finally {
      const options = summarizeOptions(interaction);
      logs.logCommand({
        userId: interaction.user.id,
        guildId: interaction.guildId,
        command: options._sub ? `${interaction.commandName} ${options._sub}` : interaction.commandName,
        options,
        success,
        error: errorMessage,
        latencyMs: Date.now() - ctx.startedAt,
        shardId: interaction.client.shard?.ids?.[0] ?? 0,
      });
    }
  }

  /** Definition of the focused option (through sub command groups). */
  function focusedOption(command, interaction) {
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand(false);
    let options = command.options ?? [];
    if (group) options = options.find((option) => option.name === group)?.options ?? [];
    if (sub) options = options.find((option) => option.name === sub)?.options ?? [];
    const name = interaction.options.getFocused(true)?.name;
    return options.find((option) => option.name === name) ?? null;
  }

  async function handleAutocomplete(interaction) {
    const command = registry.commands.get(interaction.commandName);
    const option = command ? focusedOption(command, interaction) : null;
    if (!command?.autocomplete && !option?.amountSource) return interaction.respond([]).catch(() => {});
    try {
      const user = await users.ensureUser(interaction.user, {
        locale: fromDiscordLocale(interaction.locale),
      });
      const ctx = new Context(interaction, {
        user,
        locale: normalizeLocale(user.locale || interaction.locale),
        guildConfig: null,
        module: command,
      });
      const choices = option?.amountSource
        ? amountChoices(ctx, { available: await amountAvailable(ctx.userId, option.amountSource) })
        : ((await command.autocomplete(ctx)) ?? []);
      await interaction.respond(choices.slice(0, 25));
    } catch (error) {
      log.debug({ err: error }, 'autocomplete failed');
      await interaction.respond([]).catch(() => {});
    }
  }

  async function handleComponent(interaction) {
    const parsed = parseCid(interaction.customId);
    const module = registry.handlers.get(parsed.prefix);
    if (!module) return;
    const isModal = interaction.isModalSubmit();
    const handler = isModal ? module.modals?.[parsed.action] : module.components?.[parsed.action];
    if (!handler) return;
    if (parsed.owner !== '0' && parsed.owner !== interaction.user.id) {
      const locale = normalizeLocale(interaction.locale);
      return interaction
        .reply(
          view(alert('warning', t(locale, 'common:warning_title'), t(locale, 'common:not_your_button')), {
            ephemeral: true,
          }),
        )
        .catch(() => {});
    }
    const ctx = await buildContext(interaction, module, parsed);
    try {
      const guards = { ...module.guards, ...(module.componentGuards?.[parsed.action] ?? {}) };
      await runGuards(ctx, guards, module.module);
      for (const hook of registry.hooks.beforeComponent) await hook(ctx, module).catch(() => {});
      await handler(ctx);
      for (const hook of registry.hooks.afterComponent) await hook(ctx, module).catch(() => {});
    } catch (error) {
      await sendError(ctx, error);
    }
  }

  return async function onInteraction(interaction) {
    if (interaction.user.bot) return;
    try {
      if (interaction.isAutocomplete()) return await handleAutocomplete(interaction);
      if (interaction.isChatInputCommand() || interaction.isContextMenuCommand())
        return await handleCommand(interaction);
      if (interaction.isMessageComponent() || interaction.isModalSubmit())
        return await handleComponent(interaction);
    } catch (error) {
      log.error({ err: error }, 'unhandled interaction error');
    }
  };
}
