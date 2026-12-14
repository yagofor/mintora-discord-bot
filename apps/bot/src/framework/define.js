/**
 * Declarative command definitions. Names and descriptions are resolved from
 * the `commands` i18n namespace, so every command is localized automatically.
 *
 * Example:
 *   export default defineCommand({
 *     name: 'balance',
 *     module: 'economy',
 *     options: [o.user('user')],
 *     async run(ctx) { … },
 *     components: { refresh: async (ctx) => { … } },
 *   });
 */

export const OptionType = Object.freeze({
  Subcommand: 1,
  SubcommandGroup: 2,
  String: 3,
  Integer: 4,
  Boolean: 5,
  User: 6,
  Channel: 7,
  Role: 8,
  Mentionable: 9,
  Number: 10,
  Attachment: 11,
});

const option =
  (type) =>
  (name, extra = {}) => ({ type, name, ...extra });

export const o = {
  sub: (name, options = [], extra = {}) => ({ type: OptionType.Subcommand, name, options, ...extra }),
  group: (name, subcommands = []) => ({ type: OptionType.SubcommandGroup, name, options: subcommands }),
  string: option(OptionType.String),
  int: option(OptionType.Integer),
  bool: option(OptionType.Boolean),
  user: option(OptionType.User),
  channel: option(OptionType.Channel),
  role: option(OptionType.Role),
  number: option(OptionType.Number),
  attachment: option(OptionType.Attachment),
  /**
   * Amount option accepting "1.5k", "all", "50%" — parsed with parseAmount.
   * Autocompletes All / Half / 25 % of `amountSource` ('wallet' | 'bank' | 'casino' | 'none').
   */
  amount: (name = 'amount', extra = {}) => ({
    type: OptionType.String,
    name,
    required: true,
    minLength: 1,
    maxLength: 20,
    autocomplete: true,
    amountSource: 'wallet',
    ...extra,
  }),
};

/**
 * @typedef {{
 *   name: string,
 *   type?: 1 | 2 | 3,
 *   module?: string,
 *   scope?: 'global' | 'support',
 *   options?: any[],
 *   guards?: { level?: number, economy?: boolean, permission?: string, guildOnly?: boolean, feature?: string, notJailed?: boolean, allowWhenBanned?: boolean },
 *   defaultMemberPermissions?: string | null,
 *   ephemeral?: boolean,
 *   run: (ctx: any) => Promise<any>,
 *   autocomplete?: (ctx: any) => Promise<any>,
 *   components?: Record<string, (ctx: any) => Promise<any>>,
 *   modals?: Record<string, (ctx: any) => Promise<any>>,
 *   componentGuards?: Record<string, object>,
 * }} CommandDefinition
 */

/** @param {CommandDefinition} definition */
export function defineCommand(definition) {
  return {
    type: 1,
    scope: 'global',
    module: 'general',
    options: [],
    guards: {},
    components: {},
    modals: {},
    componentGuards: {},
    ...definition,
    prefix: definition.prefix ?? definition.name,
  };
}

/**
 * Standalone component handlers that don't belong to a slash command
 * (giveaway buttons, ticket panels, appeal buttons…).
 */
export function defineComponents({
  prefix,
  module = 'general',
  guards = {},
  components = {},
  modals = {},
  componentGuards = {},
}) {
  return { kind: 'components', prefix, module, guards, components, modals, componentGuards };
}
