import { brand, getEnv } from '@mintora/config';
import { createLogger, setting } from '@mintora/core';
import { isSupportGuild, supportChannel, supportLocale, supportRole } from '@mintora/core/support/config.js';
import { alert, button, card, view } from '@mintora/discord-ui';
import { welcomeCard } from '@mintora/discord-ui/canvas/index.js';
import { translator } from '@mintora/i18n';
import { AttachmentBuilder, Events, GuildVerificationLevel } from 'discord.js';
import { mention } from '../lib/mentions.js';

const log = createLogger('support');

/* ───────────── raid detection: too many joins in a short window ───────────── */

const joins = [];
let raidUntil = 0;
const RAID_MINUTES = 30;

export function registerJoin(now = Date.now()) {
  const { joins: limit, seconds } = setting('support').raid;
  joins.push(now);
  while (joins.length && joins[0] < now - seconds * 1000) joins.shift();
  if (joins.length >= limit && now > raidUntil) {
    raidUntil = now + RAID_MINUTES * 60_000;
    return true;
  }
  return false;
}

export const inRaidMode = (now = Date.now()) => now < raidUntil;

async function startRaidMode(guild) {
  const t = translator(supportLocale());
  const previous = guild.verificationLevel;
  await guild.setVerificationLevel(GuildVerificationLevel.VeryHigh, 'Raid detected').catch(() => {});
  const modlog = supportChannel('modlog');
  const staffRole = supportRole('staff');
  if (modlog) {
    const channel = await guild.channels.fetch(modlog).catch(() => null);
    await channel
      ?.send(
        view(
          alert(
            'warning',
            t('support:raid.title'),
            t('support:raid.body', { minutes: RAID_MINUTES, staff: staffRole ? `<@&${staffRole}>` : '' }),
          ),
          {
            mentions: { roles: staffRole ? [staffRole] : [] },
          },
        ),
      )
      .catch(() => {});
  }
  setTimeout(() => {
    guild.setVerificationLevel(previous, 'Raid mode ended').catch(() => {});
  }, RAID_MINUTES * 60_000).unref();
}

/* ───────────── welcome ───────────── */

export function welcomeDm(t) {
  const { botName, supportInvite } = brand();
  return view(
    card({
      accent: 'support',
      icon: '👋',
      title: t('support:welcome.dm_title', { bot: botName }),
      body: [
        t('support:welcome.dm_body', {
          verify: supportChannel('rules') ? `<#${supportChannel('rules')}>` : '#rules',
        }),
        `**${t('support:welcome.dm_start')}**\n${mention('start')} · ${mention('daily')} · ${mention('work')} · ${mention('help')}`,
      ],
      rows: supportInvite
        ? [[button({ url: supportInvite, label: t('common:support_server'), emoji: '🛟' })]]
        : [],
    }),
  );
}

async function onMemberAdd(member) {
  if (!isSupportGuild(member.guild.id) || member.user.bot) return;
  const t = translator(supportLocale());
  if (registerJoin()) {
    log.warn({ guild: member.guild.id }, 'raid detected');
    await startRaidMode(member.guild);
  }
  const channelId = supportChannel('welcome');
  if (channelId && !inRaidMode()) {
    try {
      const channel = await member.guild.channels.fetch(channelId);
      const png = await welcomeCard({
        name: member.displayName ?? member.user.username,
        avatarUrl: member.user.displayAvatarURL({ size: 256, extension: 'png' }),
        memberCount: member.guild.memberCount,
        subtitle: t('support:welcome.card_subtitle', { count: member.guild.memberCount }),
      });
      await channel.send({
        ...view(
          card({
            accent: 'support',
            icon: '👋',
            title: t('support:welcome.title', { user: member.displayName ?? member.user.username }),
            body: [
              { gallery: [{ url: 'attachment://welcome.png' }] },
              t('support:welcome.body', {
                user: `<@${member.id}>`,
                rules: supportChannel('rules') ? `<#${supportChannel('rules')}>` : '#rules',
              }),
            ],
          }),
          { mentions: { users: [member.id] } },
        ),
        files: [new AttachmentBuilder(png, { name: 'welcome.png' })],
      });
    } catch (error) {
      log.debug({ err: error }, 'welcome message failed');
    }
  }
  if (setting('support').welcomeDm && !inRaidMode()) await member.send(welcomeDm(t)).catch(() => {});
}

async function onMemberUpdate(before, after) {
  if (!isSupportGuild(after.guild.id)) return;
  const supporter = supportRole('supporter');
  if (!before.premiumSince && after.premiumSince) {
    if (supporter) await after.roles.add(supporter, 'server boost').catch(() => {});
    const t = translator(supportLocale());
    const general = supportChannel('general');
    if (general) {
      const channel = await after.guild.channels.fetch(general).catch(() => null);
      await channel
        ?.send(
          view(
            alert('success', t('support:boost.title'), t('support:boost.body', { user: `<@${after.id}>` })),
            { mentions: { users: [after.id] } },
          ),
        )
        .catch(() => {});
    }
  } else if (before.premiumSince && !after.premiumSince && supporter) {
    await after.roles.remove(supporter, 'boost ended').catch(() => {});
  }
}

async function onAutoModAction(execution) {
  if (!isSupportGuild(execution.guild.id)) return;
  const modlog = supportChannel('modlog');
  if (!modlog || execution.action.type === 2) return; // alert messages already land in the mod log
  const t = translator(supportLocale());
  const channel = await execution.guild.channels.fetch(modlog).catch(() => null);
  await channel
    ?.send(
      view(
        alert(
          'warning',
          t('support:automod.logged', {
            user: `<@${execution.userId}>`,
            rule: execution.autoModerationRule?.name ?? execution.ruleId,
          }),
          execution.matchedKeyword ? `\`${execution.matchedKeyword}\`` : undefined,
        ),
      ),
    )
    .catch(() => {});
}

/**
 * Gateway events of the support server: welcome card + DM guide, raid
 * protection, boost thanks and AutoMod logging.
 */
export function registerSupportEvents(client) {
  client.on(Events.GuildMemberAdd, (member) =>
    onMemberAdd(member).catch((error) => log.warn({ err: error }, 'member add failed')),
  );
  client.on(Events.GuildMemberUpdate, (before, after) => onMemberUpdate(before, after).catch(() => {}));
  client.on(Events.AutoModerationActionExecution, (execution) => onAutoModAction(execution).catch(() => {}));
  client.once(Events.ClientReady, async (ready) => {
    if (!getEnv().SUPPORT_AUTO_SETUP) return;
    const guild = ready.guilds.cache.get(getEnv().SUPPORT_GUILD_ID);
    if (!guild) return;
    const { setupAutoMod, setupSupportGuild } = await import('./setup.js');
    await setupSupportGuild(guild).catch((error) => log.warn({ err: error }, 'auto setup failed'));
    // AutoMod rules are idempotent (matched by name), so they are refreshed on every start
    await setupAutoMod(guild).catch((error) => log.warn({ err: error }, 'automod setup failed'));
  });
}
