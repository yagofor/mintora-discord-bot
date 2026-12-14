import {
  SEASON_PRIZE_MIN_XP,
  SEASON_TIERS,
  SEASON_XP_PER_TIER,
  tierRewards,
} from '@mintora/core/content/season.js';
import { buyPremium, claimSeasonRewards, seasonStatus, seasonTop } from '@mintora/core/progression/season.js';
import { alert, button, card, paginationRow, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { rewardSummary } from '../../lib/progress.js';
import { economyFooter } from '../../lib/ui.js';

const TIERS_PER_PAGE = 10;

function tierLine(ctx, status, tier) {
  const { free, premium } = tierRewards(tier);
  const reached = status.tier >= tier;
  const freeDone = status.progress.claimedFree.includes(tier);
  const premiumDone = status.progress.claimedPremium.includes(tier);
  const mark = (done, locked) => (done ? '✅' : locked ? '🔒' : reached ? '🎁' : '▫️');
  return `\`${String(tier).padStart(2, ' ')}\` ${mark(freeDone, false)} ${rewardSummary(ctx, free)}  ┃  ${mark(premiumDone, !status.progress.premium)} ${rewardSummary(ctx, premium)}`;
}

export async function seasonView(ctx) {
  const { t, f } = ctx;
  const status = await seasonStatus(ctx.userId);
  const { season, progress, tier } = status;
  const next = Array.from({ length: 3 }, (_, i) => tier + 1 + i).filter((value) => value <= SEASON_TIERS);
  return view(
    card({
      accent: 'level',
      icon: '🎆',
      title: t('progress:season.title', {
        number: season.number,
        theme: t(`progress:season.themes.${season.theme}`),
      }),
      subtitle: t('progress:season.ends', { when: f.rel(season.endsAt) }),
      body: [
        `# ${t('progress:season.tier', { tier, max: SEASON_TIERS })}`,
        tier >= SEASON_TIERS
          ? `🏁 ${t('progress:season.maxed')}`
          : `${f.bar(status.xpInTier, SEASON_XP_PER_TIER, 12)} ${f.num(status.xpInTier)} / ${f.num(SEASON_XP_PER_TIER)}`,
        {
          fields: [
            [
              t('progress:season.pass'),
              progress.premium ? `💎 ${t('progress:season.premium')}` : t('progress:season.free'),
            ],
            [t('common:rank'), status.rank ? `#${f.num(status.rank)}` : '—'],
            [t('progress:season.season_xp'), f.num(progress.xp)],
          ],
          inline: true,
        },
        next.length
          ? `**${t('progress:season.next_tiers')}**\n${next.map((value) => tierLine(ctx, status, value)).join('\n')}`
          : null,
        `-# ${t('progress:season.hint')}`,
      ],
      rows: [
        [
          button({
            id: ctx.id('claim'),
            label: status.claimable
              ? t('progress:season.claim_count', { count: status.claimable })
              : t('common:claim'),
            emoji: '🎁',
            style: 'success',
            disabled: status.claimable === 0,
          }),
          button({
            id: ctx.id('premium'),
            label: progress.premium
              ? t('progress:season.premium')
              : t('progress:season.buy', { price: f.money(status.premiumPrice) }),
            emoji: '💎',
            style: 'primary',
            disabled: progress.premium,
          }),
        ],
        [
          button({ id: ctx.id('tiers', 1), label: t('progress:season.all_tiers'), emoji: '🗂️' }),
          button({ id: ctx.id('top'), label: t('progress:season.top'), emoji: '🏆' }),
        ],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

async function tiersView(ctx, page) {
  const { t } = ctx;
  const status = await seasonStatus(ctx.userId);
  const pages = Math.ceil(SEASON_TIERS / TIERS_PER_PAGE);
  const current = Math.min(pages, Math.max(1, page));
  const first = (current - 1) * TIERS_PER_PAGE + 1;
  const lines = Array.from({ length: TIERS_PER_PAGE }, (_, i) => first + i).map((tier) =>
    tierLine(ctx, status, tier),
  );
  return view(
    card({
      accent: 'level',
      icon: '🗂️',
      title: t('progress:season.all_tiers'),
      subtitle: t('progress:season.columns'),
      body: [lines.join('\n')],
      rows: [
        paginationRow({ page: current, pages, makeId: (target, tag) => ctx.id('tiers', target, tag) }),
        [button({ id: ctx.id('home'), label: t('common:back'), emoji: '↩️' })],
      ],
    }),
  );
}

async function topView(ctx) {
  const { t, f } = ctx;
  const status = await seasonStatus(ctx.userId);
  const top = await seasonTop(null, status.season.id, 10);
  const lines = top.length
    ? top.map((entry, index) => `${f.rank(index + 1)} <@${entry.userId}> · 🎆 ${f.num(entry.xp)}`)
    : [t('progress:leaderboard.empty')];
  return view(
    card({
      accent: 'level',
      icon: '🏆',
      title: t('progress:season.top'),
      subtitle: t('progress:season.prizes_hint', { min: ctx.f.num(SEASON_PRIZE_MIN_XP) }),
      body: [lines.join('\n')],
      rows: [[button({ id: ctx.id('home'), label: t('common:back'), emoji: '↩️' })]],
    }),
    { mentions: { users: [] } },
  );
}

export default defineCommand({
  name: 'season',
  module: 'progress',
  async run(ctx) {
    return ctx.reply(await seasonView(ctx));
  },
  components: {
    async home(ctx) {
      return ctx.update(await seasonView(ctx));
    },
    async tiers(ctx) {
      return ctx.update(await tiersView(ctx, Number(ctx.args[0]) || 1));
    },
    async top(ctx) {
      return ctx.update(await topView(ctx));
    },
    async claim(ctx) {
      const result = await claimSeasonRewards({ userId: ctx.userId, operationId: ctx.interaction.id });
      await ctx.update(await seasonView(ctx));
      const parts = [
        result.coins > 0n ? ctx.f.money(result.coins) : null,
        result.items.length ? `${result.items.length}× 🎁` : null,
        ...result.titles.map((title) => `🏷️ ${ctx.t(`progress:titles.${title}`)}`),
      ].filter(Boolean);
      return ctx.followUp(
        view(alert('success', ctx.t('progress:season.claimed', { count: result.tiers }), parts.join(' · ')), {
          ephemeral: true,
        }),
      );
    },
    async premium(ctx) {
      const status = await seasonStatus(ctx.userId);
      return ctx.update(
        view(
          card({
            accent: 'warning',
            icon: '💎',
            title: ctx.t('progress:season.confirm_title'),
            body: [ctx.t('progress:season.confirm_body', { price: ctx.f.money(status.premiumPrice) })],
            rows: [
              [
                button({
                  id: ctx.id('premiumok'),
                  label: ctx.t('progress:season.buy', { price: ctx.f.money(status.premiumPrice) }),
                  emoji: '💎',
                  style: 'success',
                }),
                button({ id: ctx.id('home'), label: ctx.t('common:cancel'), emoji: '✖️' }),
              ],
            ],
          }),
        ),
      );
    },
    async premiumok(ctx) {
      const result = await buyPremium({ userId: ctx.userId, operationId: ctx.interaction.id });
      await ctx.update(await seasonView(ctx));
      return ctx.followUp(
        view(alert('success', ctx.t('progress:season.bought', { price: ctx.f.money(result.cost) })), {
          ephemeral: true,
        }),
      );
    },
  },
});
