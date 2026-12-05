import { getEnv } from '@mintora/config';
import { createLogger, ledger, monetary, news } from '@mintora/core';
import { casinoOverview } from '@mintora/core/casino/index.js';
import { listCompanies } from '@mintora/core/stocks/trading.js';
import { runningLiveEvent } from '@mintora/core/support/live-events.js';
import { formatter, newsHeadline } from '@mintora/discord-ui';
import { translator } from '@mintora/i18n';
import { ActivityType } from 'discord.js';

const log = createLogger('presence');

/**
 * Live custom status that rotates through what is happening in the economy:
 * the cycle, the hottest stock, the casino jackpot, the lottery pot, the latest
 * headline, a running live event and a few tips. Statuses are global, so they
 * are written in English. Every slide reads cached state or one small query.
 */

const ROTATE_MS = 40_000;
const PHASE_EMOJI = { boom: '🚀', expansion: '📈', stable: '🌤️', recession: '🌧️', crisis: '⛈️' };

const t = translator('en');
const f = formatter('en');
const money = (value) => f.money(value, { compact: true });
const pct = (value) => `${value >= 0 ? '▲' : '▼'} ${(Math.abs(value) * 100).toFixed(1)}%`;

const SLIDES = [
  async () => {
    const state = monetary.monetarySnapshot();
    if (!state.totalSupply) return null;
    return `${PHASE_EMOJI[state.phase] ?? '🌦️'} Economy: ${t(`common:phases.${state.phase}`)} · CPI ${Number(state.cpi).toFixed(1)} · rate ${Number(state.policyRate).toFixed(2)}%`;
  },
  async () => {
    const listed = (await listCompanies()).filter((company) => company.listed && company.prevClose > 0);
    if (!listed.length) return null;
    const moves = listed.map((company) => ({ company, change: company.price / company.prevClose - 1 }));
    const hottest = moves.sort((a, b) => Math.abs(b.change) - Math.abs(a.change))[0];
    return `${hottest.change >= 0 ? '📈' : '📉'} $${hottest.company.ticker} ${hottest.company.price.toFixed(2)} ${pct(hottest.change)} today · /stocks`;
  },
  async () => {
    const { jackpot } = await casinoOverview();
    return jackpot > 0n ? `💎 Slots jackpot: ${money(jackpot)} · /casino` : null;
  },
  async () => {
    const pot = await ledger.getBalance(null, ledger.sys('lottery'));
    return pot > 0n ? `🎟️ Lottery pot: ${money(pot)} · /lottery` : null;
  },
  async () => {
    const [item] = await news.latestNews(null, { limit: 1 });
    if (!item) return null;
    return `📰 ${newsHeadline({ t, f }, item)
      .replace(/<@!?\d+>/g, 'a player')
      .replace(/[*_`~]/g, '')}`;
  },
  async () => {
    const guildId = getEnv().SUPPORT_GUILD_ID;
    const event = guildId ? await runningLiveEvent(guildId) : null;
    return event ? `🎉 Live event: ${t(`events:types.${event.type}`)} — join in the support server!` : null;
  },
  async (client) => `💬 Mention @${client.user.username} and ask me anything about the game`,
  async (client) => {
    const servers = client.guilds.cache.size;
    const members = client.guilds.cache.reduce((sum, guild) => sum + (guild.memberCount ?? 0), 0);
    return `🌍 One global economy · ${f.num(servers)} servers · ${f.compact(members)} members`;
  },
  async () => '⚡ /daily · /work · /market — start with /start',
];

const clean = (text) => String(text).replace(/\s+/g, ' ').trim().slice(0, 128);

export function startPresence(client) {
  let index = 0;
  const tick = async () => {
    for (let tries = 0; tries < SLIDES.length; tries++) {
      const slide = SLIDES[index++ % SLIDES.length];
      try {
        const state = await slide(client);
        if (!state) continue;
        client.user.setPresence({
          status: 'online',
          activities: [{ name: 'Mintora', type: ActivityType.Custom, state: clean(state) }],
        });
        return;
      } catch (error) {
        log.debug({ err: error }, 'presence slide failed');
      }
    }
  };
  tick();
  const timer = setInterval(tick, ROTATE_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
