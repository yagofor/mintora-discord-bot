'use server';

import { guilds } from '@mintora/core';
import { z } from 'zod';
import { parse, runAction } from '@/lib/actions.js';
import { discordApi } from '@/lib/discord.js';

const guildId = z.string().regex(/^\d{5,22}$/);

export async function blacklistAction(_prev, formData) {
  return runAction('guilds.manage', formData, async ({ member, form, t }) => {
    const input = parse(z.object({ guildId, reason: z.string().trim().min(3).max(500) }), form);
    await guilds.blacklistGuild({ ...input, moderatorId: member.userId, source: 'panel' });
    // Leave right away (the bot also refuses commands there and leaves on its next contact).
    const api = discordApi();
    const left = api
      ? await api
          .leaveGuild(input.guildId)
          .then(() => true)
          .catch(() => false)
      : false;
    if (left) await guilds.markGuildLeft(input.guildId).catch(() => {});
    return t(left ? 'panel:guilds.blacklisted_left' : 'panel:guilds.blacklisted');
  });
}

export async function unblacklistAction(_prev, formData) {
  return runAction('guilds.manage', formData, async ({ member, form, t }) => {
    const input = parse(z.object({ guildId }), form);
    await guilds.unblacklistGuild({ guildId: input.guildId, moderatorId: member.userId, source: 'panel' });
    return t('panel:guilds.unblacklisted');
  });
}
