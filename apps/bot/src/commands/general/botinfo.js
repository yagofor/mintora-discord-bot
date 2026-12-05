import { getVersion, inviteUrl } from '@mintora/config';
import { monetary } from '@mintora/core';
import { button, card, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';

export default defineCommand({
  name: 'botinfo',
  module: 'general',
  async run(ctx) {
    const { t, f, client } = ctx;
    let guildCount = client.guilds.cache.size;
    let memberCount = client.guilds.cache.reduce((sum, guild) => sum + (guild.memberCount ?? 0), 0);
    if (client.shard) {
      const [guildCounts, memberCounts] = await Promise.all([
        client.shard.fetchClientValues('guilds.cache.size'),
        client.shard.broadcastEval((c) =>
          c.guilds.cache.reduce((sum, guild) => sum + (guild.memberCount ?? 0), 0),
        ),
      ]).catch(() => [[guildCount], [memberCount]]);
      guildCount = guildCounts.reduce((a, b) => a + b, 0);
      memberCount = memberCounts.reduce((a, b) => a + b, 0);
    }
    const state = monetary.monetarySnapshot();
    const shardId = client.shard?.ids?.[0] ?? 0;
    const rows = [];
    const links = [];
    if (ctx.brand.supportInvite)
      links.push(button({ url: ctx.brand.supportInvite, label: t('common:support_server'), emoji: '🎫' }));
    links.push(
      button({
        url: inviteUrl(client.user.id),
        label: t('common:invite_bot'),
        emoji: '➕',
      }),
    );
    if (ctx.brand.webUrl)
      links.push(button({ url: ctx.brand.webUrl, label: t('common:dashboard'), emoji: '🌐' }));
    rows.push(links);
    return ctx.reply(
      view(
        card({
          accent: 'brand',
          icon: '🤖',
          title: ctx.brand.botName,
          subtitle: t('general:botinfo.subtitle', { version: getVersion() }),
          thumbnail: client.user.displayAvatarURL({ size: 256, extension: 'png' }),
          body: [
            {
              fields: [
                [`🌍 ${t('general:botinfo.servers')}`, f.num(guildCount)],
                [`👥 ${t('general:botinfo.users')}`, f.compact(memberCount)],
                [`🧩 ${t('general:botinfo.shard')}`, `#${shardId} / ${client.shard?.count ?? 1}`],
                [`📶 ${t('general:botinfo.ping')}`, `${Math.round(client.ws.ping)} ms`],
                [`⏱️ ${t('general:botinfo.uptime')}`, f.duration(client.uptime ?? 0)],
                [
                  `🧠 ${t('general:botinfo.memory')}`,
                  `${Math.round(process.memoryUsage().rss / 1_048_576)} MB`,
                ],
              ],
              inline: true,
            },
            '---',
            {
              fields: [
                [`🖨️ ${t('general:botinfo.supply')}`, f.money(state.totalSupply, { compact: true })],
                [`🛒 ${t('general:botinfo.cpi')}`, f.dec(state.cpi)],
              ],
              inline: true,
            },
          ],
          rows,
          footer: t('general:botinfo.footer'),
        }),
      ),
    );
  },
});
