import { getEnv } from '@mintora/config';
import { Client, GatewayIntentBits, Options, Partials } from 'discord.js';

/**
 * A memory-lean client for a global bot: messages, presences and most member
 * data are never cached, except members of the support server.
 */
export function createClient({ members = true } = {}) {
  const supportGuildId = getEnv().SUPPORT_GUILD_ID;
  const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.AutoModerationExecution];
  // assistant: messages that mention the bot (and DMs) carry their content without the privileged intent
  if (getEnv().ASSISTANT_ENABLED)
    intents.push(GatewayIntentBits.GuildMessages, GatewayIntentBits.DirectMessages);
  if (members) intents.push(GatewayIntentBits.GuildMembers);
  return new Client({
    intents,
    partials: [Partials.GuildMember, Partials.User, Partials.Channel],
    allowedMentions: { parse: [] },
    makeCache: Options.cacheWithLimits({
      ...Options.DefaultMakeCacheSettings,
      MessageManager: 0,
      PresenceManager: 0,
      ReactionManager: 0,
      ReactionUserManager: 0,
      VoiceStateManager: 0,
      StageInstanceManager: 0,
      GuildEmojiManager: 0,
      GuildStickerManager: 0,
      GuildScheduledEventManager: 0,
      GuildInviteManager: 0,
      GuildBanManager: 0,
      AutoModerationRuleManager: 0,
      ThreadMemberManager: 0,
      UserManager: { maxSize: 5_000, keepOverLimit: (user) => user.id === user.client.user?.id },
      GuildMemberManager: {
        maxSize: 0,
        keepOverLimit: (member) => member.guild.id === supportGuildId || member.id === member.client.user?.id,
      },
    }),
    sweepers: {
      ...Options.DefaultSweeperSettings,
      users: { interval: 3_600, filter: () => (user) => user.id !== user.client.user?.id },
    },
  });
}
