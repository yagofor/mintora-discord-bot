import { getEnv } from '@mintora/config';
import { translator } from '@mintora/i18n';
import { MessageFlags, REST, Routes } from 'discord.js';
import { formatter } from './format.js';

/**
 * REST-only Discord client used by the worker and the panel (and by the bot
 * for DMs). Typed notifications are rendered by registered renderers so core
 * services never depend on discord.js.
 */

const renderers = new Map();

/**
 * @param {string} type
 * @param {(data: any, ctx: { t: Function, f: ReturnType<typeof formatter>, locale: string }) => any} renderer
 */
export function registerNotification(type, renderer) {
  renderers.set(type, renderer);
}

export const notificationTypes = () => [...renderers.keys()];

export function renderNotification(type, data) {
  const renderer = renderers.get(type);
  if (!renderer) return null;
  const locale = data.locale ?? 'en';
  return renderer(data, { t: translator(locale), f: formatter(locale), locale });
}

function toBody(payload) {
  const flags = (payload.flags ?? MessageFlags.IsComponentsV2) & ~MessageFlags.Ephemeral;
  return {
    flags,
    components: (payload.components ?? []).map((component) =>
      typeof component.toJSON === 'function' ? component.toJSON() : component,
    ),
    allowed_mentions: payload.allowedMentions
      ? {
          parse: payload.allowedMentions.parse ?? [],
          users: payload.allowedMentions.users,
          roles: payload.allowedMentions.roles,
        }
      : { parse: [] },
  };
}

function toFiles(payload) {
  return (payload.files ?? []).map((entry) => ({
    name: entry.name,
    data: entry.attachment ?? entry.data,
    contentType: entry.contentType,
  }));
}

/** @param {{ token?: string }} [options] */
export function createNotifier({ token } = {}) {
  const botToken = token ?? getEnv().DISCORD_TOKEN;
  const rest = new REST({ version: '10' }).setToken(botToken || 'missing-token');
  const dmChannels = new Map();

  async function dmChannelId(userId) {
    if (dmChannels.has(userId)) return dmChannels.get(userId);
    const channel = await rest.post(Routes.userChannels(), { body: { recipient_id: userId } });
    dmChannels.set(userId, channel.id);
    return channel.id;
  }

  const api = {
    rest,
    enabled: Boolean(botToken),

    async send(channelId, payload) {
      return rest.post(Routes.channelMessages(channelId), { body: toBody(payload), files: toFiles(payload) });
    },

    async edit(channelId, messageId, payload) {
      return rest.patch(Routes.channelMessage(channelId, messageId), {
        body: { ...toBody(payload), attachments: payload.files?.length ? undefined : [] },
        files: toFiles(payload),
      });
    },

    async remove(channelId, messageId) {
      return rest.delete(Routes.channelMessage(channelId, messageId)).catch(() => null);
    },

    async dm(userId, payload) {
      const channelId = await dmChannelId(userId);
      return api.send(channelId, payload);
    },

    /** Makes the bot leave a server (blacklist). */
    async leaveGuild(guildId) {
      return rest.delete(Routes.userGuild(guildId));
    },

    async addRole(guildId, userId, roleId, reason) {
      return rest.put(Routes.guildMemberRole(guildId, userId, roleId), { reason });
    },

    async removeRole(guildId, userId, roleId, reason) {
      return rest.delete(Routes.guildMemberRole(guildId, userId, roleId), { reason });
    },

    /**
     * Renders and delivers a typed notification. Never throws.
     * `data.channelId` posts to a channel, otherwise the user (`data.userId`) gets a DM.
     */
    async notify(type, data) {
      if (!api.enabled) return { delivered: false, reason: 'no-token' };
      let payload;
      try {
        payload = renderNotification(type, data);
      } catch (error) {
        return { delivered: false, reason: 'render-failed', error: error.message };
      }
      if (!payload) return { delivered: false, reason: 'no-renderer' };
      try {
        const message = data.channelId
          ? await api.send(data.channelId, payload)
          : await api.dm(data.userId, payload);
        return { delivered: true, messageId: message.id, channelId: message.channel_id };
      } catch (error) {
        return { delivered: false, reason: 'discord-error', code: error.code, error: error.message };
      }
    },
  };
  return api;
}
