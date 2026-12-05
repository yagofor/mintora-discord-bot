import { discordLocalizations, t } from '@mintora/i18n';
import { OptionType } from './define.js';

/**
 * Converts a command definition into the Discord API JSON body with name,
 * description and choice localizations for every supported language.
 */

const NAME_REGEX = /^[-_'\p{L}\p{N}\p{sc=Deva}\p{sc=Thai}]{1,32}$/u;

function english(key, fallback) {
  const value = t('en', key);
  if (!value || value === key) {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing English localization: ${key}`);
  }
  return value;
}

function validNames(map) {
  const result = {};
  for (const [locale, value] of Object.entries(map)) {
    const lower = value.toLowerCase();
    if (NAME_REGEX.test(lower)) result[locale] = lower;
  }
  return result;
}

function truncateMap(map, max) {
  return Object.fromEntries(Object.entries(map).map(([key, value]) => [key, value.slice(0, max)]));
}

function buildOption(option, path) {
  const json = {
    type: option.type,
    name: option.name,
    description: english(`${path}.description`).slice(0, 100),
    name_localizations: validNames(discordLocalizations(`${path}.name`)),
    description_localizations: truncateMap(discordLocalizations(`${path}.description`), 100),
  };
  if (option.type === OptionType.Subcommand || option.type === OptionType.SubcommandGroup) {
    const childKey = option.type === OptionType.SubcommandGroup ? 'sub' : 'options';
    json.options = (option.options ?? []).map((child) =>
      buildOption(child, `${path}.${childKey}.${child.name}`),
    );
    return json;
  }
  if (option.required) json.required = true;
  if (option.autocomplete) json.autocomplete = true;
  if (option.choices) {
    json.choices = option.choices.map((choice) => {
      const value = typeof choice === 'object' ? choice.value : choice;
      const key = `${path}.choices.${value}`;
      return {
        name: english(key, typeof choice === 'object' && choice.name ? choice.name : String(value)).slice(
          0,
          100,
        ),
        value,
        name_localizations: truncateMap(discordLocalizations(key), 100),
      };
    });
  }
  if (option.min !== undefined) json.min_value = option.min;
  if (option.max !== undefined) json.max_value = option.max;
  if (option.minLength !== undefined) json.min_length = option.minLength;
  if (option.maxLength !== undefined) json.max_length = option.maxLength;
  if (option.channelTypes) json.channel_types = option.channelTypes;
  return json;
}

/** Path of a top-level option: options for plain commands, sub/group for nested ones. */
function childPath(base, option) {
  if (option.type === OptionType.Subcommand) return `${base}.sub.${option.name}`;
  if (option.type === OptionType.SubcommandGroup) return `${base}.group.${option.name}`;
  return `${base}.options.${option.name}`;
}

export function toCommandJSON(command) {
  const base = `commands:${command.name}`;
  if (command.type === 2 || command.type === 3) {
    return {
      type: command.type,
      name: english(`${base}.name`, command.name).slice(0, 32),
      name_localizations: truncateMap(discordLocalizations(`${base}.name`), 32),
      contexts: command.contexts ?? [0],
      integration_types: [0],
      default_member_permissions: command.defaultMemberPermissions ?? null,
    };
  }
  return {
    type: 1,
    name: command.name,
    description: english(`${base}.description`).slice(0, 100),
    name_localizations: validNames(discordLocalizations(`${base}.name`)),
    description_localizations: truncateMap(discordLocalizations(`${base}.description`), 100),
    options: (command.options ?? []).map((option) => buildOption(option, childPath(base, option))),
    contexts: command.contexts ?? (command.scope === 'support' ? [0] : [0, 1]),
    integration_types: [0],
    default_member_permissions: command.defaultMemberPermissions ?? null,
    nsfw: false,
  };
}

/** Validates a command JSON body against Discord's rules (used by tests and the check script). */
export function validateCommandJSON(json) {
  const problems = [];
  const validName = (name) => NAME_REGEX.test(name) && name === name.toLowerCase();
  const visit = (node, where, chatInput) => {
    if (chatInput) {
      if (!validName(node.name)) problems.push(`${where}: invalid name "${node.name}"`);
      for (const [locale, name] of Object.entries(node.name_localizations ?? {})) {
        if (!validName(name)) problems.push(`${where}: invalid ${locale} name "${name}"`);
      }
      const length = node.description?.length ?? 0;
      if (length < 1 || length > 100) problems.push(`${where}: description length ${length}`);
    }
    const options = node.options ?? [];
    if (options.length > 25) problems.push(`${where}: more than 25 options`);
    const seen = new Set();
    let seenOptional = false;
    for (const child of options) {
      if (seen.has(child.name)) problems.push(`${where}: duplicate option ${child.name}`);
      seen.add(child.name);
      for (const [locale, name] of Object.entries(child.name_localizations ?? {})) {
        const clash = options.some(
          (other) => other !== child && (other.name_localizations?.[locale] ?? other.name) === name,
        );
        if (clash) problems.push(`${where}: duplicate ${locale} option name "${name}"`);
      }
      const nested = child.type === OptionType.Subcommand || child.type === OptionType.SubcommandGroup;
      if (!nested) {
        if (!child.required) seenOptional = true;
        else if (seenOptional) problems.push(`${where}: required option ${child.name} after an optional one`);
      }
      for (const choice of child.choices ?? []) {
        if (!choice.name || choice.name.length > 100)
          problems.push(`${where}: invalid choice ${choice.value}`);
      }
      if ((child.choices?.length ?? 0) > 25) problems.push(`${where}: more than 25 choices`);
      visit(child, `${where} > ${child.name}`, true);
    }
  };
  visit(json, json.name, json.type === 1);
  return problems;
}
