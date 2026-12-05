import { users, ValidationError } from '@mintora/core';
import { levelCrate, MAX_LEVEL, MAX_PRESTIGE, totalXpFor, UNLOCKS } from '@mintora/core/content/levels.js';
import { rankOf } from '@mintora/core/leaderboards/index.js';
import { levelProgress, prestige, prestigeBonus } from '@mintora/core/progression/levels.js';
import { button, card, view } from '@mintora/discord-ui';
import { defineCommand, o } from '../../framework/define.js';
import { economyFooter } from '../../lib/ui.js';

/** Next roadmap entries after the current level. */
const upcoming = (level, count = 3) => UNLOCKS.filter((entry) => entry.level > level).slice(0, count);
const unlockText = (ctx, entry) => entry.keys.map((key) => ctx.t(`progress:unlocks.${key}`)).join(', ');

export async function levelView(ctx, target = ctx.discordUser) {
  const { t, f } = ctx;
  const own = target.id === ctx.userId;
  const user = own ? await users.getUser(ctx.userId) : await users.getUser(target.id);
  if (!user) throw new ValidationError('errors:user_not_found');
  const progress = levelProgress(user);
  const rank = await rankOf('level', user.id).catch(() => null);
  const next = upcoming(user.level);
  const crateAt = Math.ceil((user.level + 1) / 5) * 5;
  const stars = user.prestige > 0 ? ` ${'⭐'.repeat(Math.min(user.prestige, 10))}` : '';
  const body = [
    `# ${t('common:level')} ${user.level}${stars}`,
    progress.max
      ? `🏁 ${t('progress:level.max_reached')}`
      : `${f.bar(progress.xp, progress.needed, 12)} ${f.num(progress.xp)} / ${f.num(progress.needed)} XP`,
    {
      fields: [
        [t('progress:level.total_xp'), f.num(Number(user.totalXp ?? 0) || totalXpFor(user.level) + user.xp)],
        [
          t('progress:level.prestige'),
          user.prestige > 0 ? `${user.prestige} · +${f.pct(prestigeBonus(user) - 1, true)}` : '—',
        ],
        [t('common:rank'), rank ? `#${f.num(rank.rank)}` : '—'],
      ],
      inline: true,
    },
    next.length
      ? `**${t('progress:level.next_unlocks')}**\n${next.map((entry) => `🔒 ${t('common:level')} ${entry.level} · ${unlockText(ctx, entry)}`).join('\n')}`
      : null,
    !progress.max && levelCrate(crateAt)
      ? `-# 🎁 ${t('progress:level.next_crate', { level: crateAt })}`
      : null,
  ];
  const rows = own
    ? [
        [
          button({ id: ctx.id('roadmap'), label: t('progress:level.roadmap'), emoji: '🗺️', style: 'primary' }),
          button({
            id: ctx.id('prestige'),
            label: t('progress:level.prestige_button'),
            emoji: '🌟',
            disabled: user.level < MAX_LEVEL || user.prestige >= MAX_PRESTIGE,
          }),
        ],
      ]
    : [];
  return view(
    card({
      accent: 'level',
      icon: '⭐',
      title: own
        ? t('progress:level.title')
        : t('progress:level.title_of', { user: target.globalName ?? target.username }),
      thumbnail: target.displayAvatarURL?.({ size: 128, extension: 'png' }),
      body,
      rows,
      footer: economyFooter(ctx),
    }),
  );
}

export function roadmapView(ctx, user) {
  const { t } = ctx;
  const lines = UNLOCKS.map((entry) => {
    const done = user.level >= entry.level || user.prestige > 0;
    return `${done ? '✅' : '🔒'} **${t('common:level')} ${entry.level}** · ${unlockText(ctx, entry)}`;
  });
  return view(
    card({
      accent: 'level',
      icon: '🗺️',
      title: t('progress:level.roadmap'),
      subtitle: t('progress:level.roadmap_subtitle'),
      body: [lines.join('\n'), `-# ${t('progress:level.roadmap_hint')}`],
      rows: [[button({ id: ctx.id('back'), label: t('common:back'), emoji: '↩️' })]],
    }),
  );
}

function prestigeConfirmView(ctx, user) {
  const { t, f } = ctx;
  return view(
    card({
      accent: 'warning',
      icon: '🌟',
      title: t('progress:level.prestige_title', { next: user.prestige + 1 }),
      body: [t('progress:level.prestige_body', { bonus: f.pct(0.05 * (user.prestige + 1), true) })],
      rows: [
        [
          button({
            id: ctx.id('prestigeok'),
            label: t('progress:level.prestige_confirm'),
            emoji: '🌟',
            style: 'danger',
          }),
          button({ id: ctx.id('back'), label: t('common:cancel'), emoji: '✖️' }),
        ],
      ],
    }),
  );
}

export default defineCommand({
  name: 'level',
  module: 'progress',
  guards: { economy: false },
  options: [o.user('user')],
  async run(ctx) {
    const target = ctx.userOption('user') ?? ctx.discordUser;
    if (target.bot) throw new ValidationError('errors:bot_target');
    return ctx.reply(await levelView(ctx, target));
  },
  components: {
    async roadmap(ctx) {
      return ctx.update(roadmapView(ctx, await users.getUser(ctx.userId)));
    },
    async back(ctx) {
      return ctx.update(await levelView(ctx));
    },
    async prestige(ctx) {
      return ctx.update(prestigeConfirmView(ctx, await users.getUser(ctx.userId)));
    },
    async prestigeok(ctx) {
      await prestige(null, ctx.userId);
      return ctx.update(await levelView(ctx));
    },
  },
});
