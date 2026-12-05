import { createLogger, setting } from '@mintora/core';
import { SUPPORT_CATEGORIES, SUPPORT_ROLES } from '@mintora/core/content/support.js';
import { saveSupportLayout, supportLocale } from '@mintora/core/support/config.js';
import { translator } from '@mintora/i18n';
import {
  AutoModerationActionType as A,
  ChannelType,
  AutoModerationRuleEventType as E,
  AutoModerationRuleKeywordPresetType as K,
  PermissionFlagsBits as P,
  AutoModerationRuleTriggerType as T,
} from 'discord.js';
import { guidePanel, rolesPanel, rulesPanel, ticketPanel } from './panels.js';

const log = createLogger('support-setup');

const BOT_ALLOW = [
  P.ViewChannel,
  P.SendMessages,
  P.EmbedLinks,
  P.AttachFiles,
  P.ReadMessageHistory,
  P.ManageMessages,
  P.ManageChannels,
  P.ManageThreads,
  P.CreatePrivateThreads,
  P.SendMessagesInThreads,
  P.Connect,
];

/** Permission overwrites for an access level. */
export function overwritesFor(access, { everyone, verified, staff, bot, language }) {
  const list = [{ id: bot, allow: BOT_ALLOW }];
  if (staff)
    list.push({
      id: staff,
      allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.ManageMessages, P.ManageThreads],
    });
  switch (access) {
    case 'public':
      list.push({
        id: everyone,
        allow: [P.ViewChannel, P.ReadMessageHistory],
        deny: [P.SendMessages, P.CreatePublicThreads, P.Connect],
      });
      break;
    case 'verified':
      list.push({ id: everyone, deny: [P.ViewChannel] });
      if (verified) list.push({ id: verified, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory] });
      break;
    case 'board':
      list.push({ id: everyone, deny: [P.ViewChannel] });
      if (verified)
        list.push({
          id: verified,
          allow: [P.ViewChannel, P.ReadMessageHistory],
          deny: [P.SendMessages, P.CreatePublicThreads],
        });
      break;
    case 'language':
      list.push({ id: everyone, deny: [P.ViewChannel] });
      if (language)
        list.push({
          id: language,
          allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AddReactions, P.AttachFiles],
        });
      break;
    default:
      list.push({ id: everyone, deny: [P.ViewChannel] });
  }
  return list;
}

/** Brings a reused channel / role in line with the template (name, topic). Never fails setup. */
async function restyle(entry, changes, restyled) {
  const diff = Object.fromEntries(
    Object.entries(changes).filter(([key, value]) => value !== undefined && entry[key] !== value),
  );
  if (!Object.keys(diff).length || typeof entry.edit !== 'function') return;
  await entry
    .edit({ ...diff, reason: 'Mintora support setup' })
    .then(() => restyled.push(entry.name))
    .catch((error) => log.warn({ err: error, name: entry.name }, 'restyle failed'));
}

const findByName = (collection, name, type) =>
  collection.find(
    (entry) => entry.name.toLowerCase() === name.toLowerCase() && (type === undefined || entry.type === type),
  );

/**
 * Creates or reuses every template role, category, channel and panel.
 * @returns {Promise<{ created: string[], reused: string[], layout: object }>}
 */
export async function setupSupportGuild(guild, { actorId } = {}) {
  const t = translator(supportLocale());
  const stored = setting('support');
  const created = [];
  const reused = [];
  const restyled = [];
  const roles = {};
  const channels = {};
  const messages = { ...(stored.messages ?? {}) };

  await guild.roles.fetch();
  for (const role of SUPPORT_ROLES) {
    const name = t(`support:template.roles.${role.key}`);
    let found = stored.roles?.[role.key] ? guild.roles.cache.get(stored.roles[role.key]) : null;
    found ??= findByName(guild.roles.cache, name);
    if (!found) {
      found = await guild.roles.create({
        name,
        color: role.color || undefined,
        hoist: Boolean(role.hoist),
        mentionable: role.selfAssign === 'ping',
        reason: 'Mintora support setup',
      });
      created.push(`@${name}`);
    } else {
      reused.push(`@${name}`);
      await restyle(found, { name }, restyled);
    }
    roles[role.key] = found.id;
  }

  const ids = {
    everyone: guild.roles.everyone.id,
    verified: roles.verified,
    staff: roles.staff,
    bot: guild.client.user.id,
  };
  await guild.channels.fetch();
  for (const category of SUPPORT_CATEGORIES) {
    const categoryName = t(`support:template.categories.${category.key}`);
    let parent = stored.channels?.[`category_${category.key}`]
      ? guild.channels.cache.get(stored.channels[`category_${category.key}`])
      : null;
    parent ??= findByName(guild.channels.cache, categoryName, ChannelType.GuildCategory);
    if (!parent) {
      parent = await guild.channels.create({
        name: categoryName,
        type: ChannelType.GuildCategory,
        permissionOverwrites: overwritesFor(category.access ?? category.channels[0]?.access ?? 'public', ids),
      });
      created.push(categoryName);
    } else {
      reused.push(categoryName);
      await restyle(parent, { name: categoryName }, restyled);
    }
    channels[`category_${category.key}`] = parent.id;
    for (const channel of category.channels) {
      const type = channel.type === 'voice' ? ChannelType.GuildVoice : ChannelType.GuildText;
      const name = t(`support:template.channels.${channel.key}`);
      let found = stored.channels?.[channel.key]
        ? guild.channels.cache.get(stored.channels[channel.key])
        : null;
      found ??= findByName(guild.channels.cache, name, type);
      const topic = type === ChannelType.GuildText ? t(`support:template.topics.${channel.key}`) : undefined;
      const permissionOverwrites = overwritesFor(channel.access, {
        ...ids,
        language: channel.role ? roles[channel.role] : undefined,
      });
      if (!found) {
        found = await guild.channels.create({ name, type, parent: parent.id, topic, permissionOverwrites });
        created.push(`#${name}`);
      } else {
        reused.push(`#${name}`);
        // stats channels are renamed live by the worker; only restyle the rest
        await restyle(found, { name: channel.type === 'voice' ? undefined : name, topic }, restyled);
        if (channel.access === 'language' && found.parentId !== parent.id && typeof found.edit === 'function')
          await found.edit({ parent: parent.id, permissionOverwrites }).catch(() => {});
      }
      channels[channel.key] = found.id;
    }
  }

  // keep the template order: categories first, then channels inside each category
  if (typeof guild.channels.setPositions === 'function') {
    const positions = [];
    SUPPORT_CATEGORIES.forEach((category, index) => {
      positions.push({ channel: channels[`category_${category.key}`], position: index });
      category.channels.forEach((channel, inner) => {
        positions.push({ channel: channels[channel.key], position: inner });
      });
    });
    await guild.channels.setPositions(positions).catch((error) => log.warn({ err: error }, 'reorder failed'));
  }

  // persistent panels: edit the stored message when it still exists, otherwise post a new one
  const panels = [
    ['rules', 'rules', rulesPanel],
    ['roles', 'roles', rolesPanel],
    ['tickets', 'tickets', ticketPanel],
    ['guide', 'guide', guidePanel],
  ];
  for (const [messageKey, channelKey, render] of panels) {
    const channel = guild.channels.cache.get(channels[channelKey]);
    if (!channel?.isTextBased()) continue;
    const payload = render({ t, roles, locale: supportLocale() });
    const existing = messages[messageKey]
      ? await channel.messages.fetch(messages[messageKey]).catch(() => null)
      : null;
    if (existing) {
      await existing.edit(payload);
      reused.push(`panel:${messageKey}`);
    } else {
      const message = await channel.send(payload);
      messages[messageKey] = message.id;
      created.push(`panel:${messageKey}`);
    }
  }

  await saveSupportLayout({ channels, roles, messages }, { actorId });
  log.info(
    { created: created.length, reused: reused.length, restyled: restyled.length },
    'support server set up',
  );
  return { created, reused, restyled, layout: { channels, roles, messages } };
}

/** Native AutoMod rules (idempotent by name). */
export async function setupAutoMod(guild) {
  const t = translator(supportLocale());
  const alert = setting('support').channels?.modlog;
  const staffRole = setting('support').roles?.staff;
  const actions = (extra = []) => [
    { type: A.BlockMessage },
    ...(alert ? [{ type: A.SendAlertMessage, metadata: { channel: alert } }] : []),
    ...extra,
  ];
  const rules = [
    {
      key: 'presets',
      triggerType: T.KeywordPreset,
      triggerMetadata: { presets: [K.Profanity, K.SexualContent, K.Slurs] },
      actions: actions(),
    },
    { key: 'spam', triggerType: T.Spam, actions: actions() },
    {
      key: 'mentions',
      triggerType: T.MentionSpam,
      triggerMetadata: { mentionTotalLimit: 5, mentionRaidProtectionEnabled: true },
      actions: actions([{ type: A.Timeout, metadata: { durationSeconds: 600 } }]),
    },
    {
      key: 'invites',
      triggerType: T.Keyword,
      triggerMetadata: { regexPatterns: ['(discord\\.gg|discord(app)?\\.com/invite)/[a-z0-9-]+'] },
      actions: actions(),
    },
  ];
  const existing = await guild.autoModerationRules.fetch();
  const result = [];
  for (const rule of rules) {
    const name = `Mintora · ${t(`support:automod.${rule.key}`)}`.slice(0, 100);
    const body = {
      name,
      eventType: E.MessageSend,
      triggerType: rule.triggerType,
      triggerMetadata: rule.triggerMetadata,
      actions: rule.actions,
      enabled: true,
      exemptRoles: staffRole ? [staffRole] : [],
    };
    const current = existing.find(
      (entry) =>
        entry.name === name ||
        (entry.triggerType === rule.triggerType &&
          entry.name.startsWith('Mintora ·') &&
          rule.triggerType !== T.Keyword),
    );
    try {
      if (current) {
        const { triggerType: _ignored, ...editable } = body;
        await current.edit(editable);
      } else await guild.autoModerationRules.create(body);
      result.push({ key: rule.key, ok: true });
    } catch (error) {
      log.warn({ err: error, rule: rule.key }, 'automod rule failed');
      result.push({ key: rule.key, ok: false, error: error.message });
    }
  }
  return result;
}
