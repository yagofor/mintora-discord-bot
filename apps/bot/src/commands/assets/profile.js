import { users, ValidationError } from '@mintora/core';
import { JOB_MAP } from '@mintora/core/jobs/index.js';
import { levelProgress } from '@mintora/core/progression/levels.js';
import {
  equipBackground,
  equipTitle,
  MAX_SHOWCASE,
  profileOverview,
  setShowcase,
} from '@mintora/core/progression/profile.js';
import { button, card, select, view } from '@mintora/discord-ui';
import { profileCard } from '@mintora/discord-ui/canvas/index.js';
import { AttachmentBuilder } from 'discord.js';
import { defineCommand, o } from '../../framework/define.js';
import { economyFooter } from '../../lib/ui.js';

const BADGE_ICONS = { season: '🎆', statue: '🗽', genesis: '🏆', founder: '👑' };
const badgeText = (ctx, badge) => `${BADGE_ICONS[badge] ?? '📛'} ${ctx.t(`progress:badges.${badge}`)}`;
const plain = (value) => {
  const n = Number(value);
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  return n.toLocaleString('en-US');
};

export async function profileView(ctx, target = ctx.discordUser) {
  const { t, f } = ctx;
  if (target.bot) throw new ValidationError('errors:bot_target');
  await users.ensureUser(target);
  const data = await profileOverview(target.id);
  const { user } = data;
  const progress = levelProgress(user);
  const job = user.jobKey ? JOB_MAP.get(user.jobKey) : null;
  const titleText = data.title ? t(`progress:titles.${data.title}`) : null;
  const png = await profileCard({
    name: target.globalName ?? target.username ?? 'Player',
    title: titleText ?? undefined,
    avatarUrl: target.displayAvatarURL?.({ size: 256, extension: 'png' }),
    level: user.level,
    prestige: user.prestige,
    xp: progress.xp,
    xpNeeded: progress.needed,
    background: data.background,
    stats: [
      { label: t('assets:profile.stats.networth'), value: plain(data.netWorth) },
      { label: t('assets:profile.stats.rank'), value: data.rank ? `#${data.rank}` : '—' },
      { label: t('assets:profile.stats.achievements'), value: String(data.achievements) },
      { label: t('assets:profile.stats.streak'), value: String(user.dailyStreak ?? 0) },
    ],
    footer: t('assets:profile.since', { date: new Date(user.createdAt).toISOString().slice(0, 10) }),
  });
  const file = new AttachmentBuilder(png, { name: 'profile.png' });
  const own = target.id === ctx.userId;
  return view(
    card({
      accent: 'social',
      icon: '🪪',
      title: titleText
        ? `${target.globalName ?? target.username} · ${titleText}`
        : (target.globalName ?? target.username),
      body: [
        { gallery: [{ url: 'attachment://profile.png', description: t('assets:profile.alt') }] },
        data.showcase.length ? data.showcase.map((badge) => badgeText(ctx, badge)).join(' · ') : null,
        `💼 ${job ? t(`work:jobs.${user.jobKey}.name`) : t('assets:profile.no_job')} · 🔥 ${f.num(user.dailyStreak ?? 0)} · 💎 ${f.money(data.netWorth, { compact: 'auto' })}`,
      ],
      rows: own
        ? [
            [
              button({
                id: `profile:edit:${ctx.userId}`,
                label: t('assets:profile.customize'),
                emoji: '🎨',
                style: 'primary',
              }),
            ],
          ]
        : [],
      footer: economyFooter(ctx),
    }),
    { files: [file] },
  );
}

async function customizeView(ctx) {
  const { t } = ctx;
  const data = await profileOverview(ctx.userId);
  const { titles, backgrounds, badges } = data.options;
  const rows = [
    [
      select({
        id: ctx.id('title'),
        placeholder: t('assets:profile.choose_title'),
        options: [
          { label: t('assets:profile.no_title'), value: 'none', emoji: '🚫', default: !data.title },
          ...titles.slice(0, 24).map((title) => ({
            label: t(`progress:titles.${title}`),
            value: title,
            emoji: '🏷️',
            default: title === data.title,
          })),
        ],
      }),
    ],
    [
      select({
        id: ctx.id('bg'),
        placeholder: t('assets:profile.choose_background'),
        options: backgrounds.slice(0, 25).map((background) => ({
          label: t(`assets:backgrounds.${background}`),
          value: background,
          emoji: '🖼️',
          default: background === data.background,
        })),
      }),
    ],
  ];
  if (badges.length) {
    rows.push([
      select({
        id: ctx.id('badges'),
        placeholder: t('assets:profile.choose_badges', { max: MAX_SHOWCASE }),
        min: 0,
        max: Math.min(MAX_SHOWCASE, badges.length),
        options: badges.slice(0, 25).map((badge) => ({
          label: t(`progress:badges.${badge}`),
          value: badge,
          emoji: BADGE_ICONS[badge] ?? '📛',
          default: data.showcase.includes(badge),
        })),
      }),
    ]);
  }
  return view(
    card({
      accent: 'social',
      icon: '🎨',
      title: t('assets:profile.customize'),
      body: [t('assets:profile.customize_hint')],
      rows,
    }),
    { ephemeral: true },
  );
}

export default [
  defineCommand({
    name: 'profile',
    module: 'general',
    guards: { economy: false },
    options: [o.user('user')],
    async run(ctx) {
      await ctx.defer();
      return ctx.reply(await profileView(ctx, ctx.userOption('user') ?? ctx.discordUser));
    },
    components: {
      async edit(ctx) {
        return ctx.reply(await customizeView(ctx));
      },
      async title(ctx) {
        await equipTitle({ userId: ctx.userId, title: ctx.values[0] === 'none' ? null : ctx.values[0] });
        return ctx.update(await customizeView(ctx));
      },
      async bg(ctx) {
        await equipBackground({ userId: ctx.userId, background: ctx.values[0] });
        return ctx.update(await customizeView(ctx));
      },
      async badges(ctx) {
        await setShowcase({ userId: ctx.userId, badges: ctx.values });
        return ctx.update(await customizeView(ctx));
      },
    },
  }),
  defineCommand({
    name: 'View profile',
    type: 2,
    prefix: 'profilemenu',
    module: 'general',
    guards: { economy: false },
    async run(ctx) {
      await ctx.defer({ ephemeral: true });
      return ctx.reply(await profileView(ctx, ctx.interaction.targetUser));
    },
  }),
];
