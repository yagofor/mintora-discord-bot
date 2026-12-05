import { Context } from '../src/framework/context.js';

/** Minimal Discord user stub. */
export function fakeDiscordUser(user) {
  return {
    id: user.id,
    username: user.username,
    globalName: null,
    bot: false,
    displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png',
    toString: () => `<@${user.id}>`,
  };
}

/** Context with a stubbed interaction that records every response. */
export function fakeContext(
  user,
  { locale = 'en', prefix = 'test', guildId = null, values = [], fields = {} } = {},
) {
  const sent = [];
  const discordUser = fakeDiscordUser(user);
  const interaction = {
    id: `int-${Math.random().toString(36).slice(2)}`,
    user: discordUser,
    client: {
      user: { id: '1', displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/1.png' },
      guilds: { cache: new Map() },
    },
    guildId,
    guild: null,
    values,
    deferred: false,
    replied: false,
    isMessageComponent: () => false,
    isModalSubmit: () => false,
    fields: { getTextInputValue: (id) => fields[id] },
    reply: async (payload) => {
      interaction.replied = true;
      sent.push({ kind: 'reply', payload });
    },
    editReply: async (payload) => sent.push({ kind: 'editReply', payload }),
    followUp: async (payload) => sent.push({ kind: 'followUp', payload }),
    update: async (payload) => sent.push({ kind: 'update', payload }),
    deferReply: async () => {
      interaction.deferred = true;
    },
    showModal: async (modal) => sent.push({ kind: 'modal', payload: modal }),
  };
  const ctx = new Context(interaction, { user, locale, guildConfig: null, module: { prefix } });
  ctx.sent = sent;
  return ctx;
}
