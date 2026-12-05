import { BOARD_ICONS, BOARDS, leaderboardPage, rankOf } from '@mintora/core/leaderboards/index.js';
import { button, card, escapeMarkdown, paginationRow, select, view } from '@mintora/discord-ui';
import { defineCommand, o } from '../../framework/define.js';

const MONEY_BOARDS = new Set(['networth', 'wallet', 'weekly', 'casino', 'portfolio']);

function formatValue(ctx, board, entry) {
  const { f } = ctx;
  switch (board) {
    case 'level':
      return `⭐ ${f.num(entry.value)}${entry.prestige ? ` · P${entry.prestige}` : ''}`;
    case 'streak':
      return `🔥 ${f.num(entry.value)}`;
    case 'season':
      return `🎆 ${f.num(entry.value)} XP`;
    case 'achievements':
      return `🏆 ${f.num(entry.value)}`;
    default:
      return MONEY_BOARDS.has(board) ? f.money(BigInt(entry.value), { compact: 'auto' }) : f.num(entry.value);
  }
}

export async function leaderboardView(ctx, { board = 'networth', scope = 'global', page = 1 } = {}) {
  const { t, f } = ctx;
  const active = BOARDS.includes(board) ? board : 'networth';
  const where = scope === 'server' && ctx.guildId ? 'server' : 'global';
  const guildId = where === 'server' ? ctx.guildId : null;
  const data = await leaderboardPage(active, { scope: where, guildId, page });
  const mine = await rankOf(active, ctx.userId, { guildId }).catch(() => null);
  const name = (entry) =>
    where === 'server' ? `<@${entry.userId}>` : `**${escapeMarkdown(entry.name || '???')}**`;
  const lines = data.entries.length
    ? data.entries.map(
        (entry) =>
          `${f.rank(entry.rank)} ${name(entry)}${entry.userId === ctx.userId ? ' 👈' : ''} · ${formatValue(ctx, active, entry)}`,
      )
    : [t('progress:leaderboard.empty')];
  const current = Math.min(Math.max(1, page), data.pages);
  return view(
    card({
      accent: 'level',
      icon: BOARD_ICONS[active],
      title: t(`progress:leaderboard.boards.${active}`),
      subtitle:
        where === 'server'
          ? t('progress:leaderboard.server', { server: ctx.guild?.name ?? '' })
          : t('progress:leaderboard.global'),
      body: [
        lines.join('\n'),
        '---',
        mine
          ? `👤 ${t('progress:leaderboard.you', { rank: f.num(mine.rank), value: formatValue(ctx, active, { ...mine, prestige: undefined }) })}`
          : `👤 ${t('progress:leaderboard.unranked')}`,
        `-# ${where === 'global' ? t('progress:leaderboard.updated', { when: f.rel(data.updatedAt) }) : t('progress:leaderboard.server_hint')} · ${t('progress:leaderboard.privacy')}`,
      ],
      rows: [
        [
          select({
            id: ctx.id('board', where),
            placeholder: t('progress:leaderboard.choose'),
            options: BOARDS.map((key) => ({
              label: t(`progress:leaderboard.boards.${key}`),
              value: key,
              emoji: BOARD_ICONS[key],
              default: key === active,
            })),
          }),
        ],
        paginationRow({
          page: current,
          pages: data.pages,
          makeId: (target, tag) => ctx.id('page', active, where, target, tag),
        }),
        [
          button({
            id: ctx.id('scope', active, 'server'),
            label: t('common:server'),
            emoji: '🏠',
            style: where === 'server' ? 'primary' : 'secondary',
            disabled: !ctx.guildId || where === 'server',
          }),
          button({
            id: ctx.id('scope', active, 'global'),
            label: t('common:global'),
            emoji: '🌍',
            style: where === 'global' ? 'primary' : 'secondary',
            disabled: where === 'global',
          }),
        ],
      ],
    }),
    { mentions: { users: [] } },
  );
}

export default defineCommand({
  name: 'leaderboard',
  module: 'leaderboard',
  guards: { economy: false },
  options: [
    o.string('board', { choices: [...BOARDS] }),
    o.string('scope', { choices: ['server', 'global'] }),
  ],
  async run(ctx) {
    await ctx.defer();
    return ctx.reply(
      await leaderboardView(ctx, {
        board: ctx.str('board') ?? 'networth',
        scope: ctx.str('scope') ?? (ctx.guildId ? 'server' : 'global'),
      }),
    );
  },
  components: {
    async board(ctx) {
      return ctx.update(await leaderboardView(ctx, { board: ctx.values[0], scope: ctx.args[0] }));
    },
    async page(ctx) {
      const [board, scope, page] = ctx.args;
      return ctx.update(await leaderboardView(ctx, { board, scope, page: Number(page) || 1 }));
    },
    async scope(ctx) {
      const [board, scope] = ctx.args;
      return ctx.update(await leaderboardView(ctx, { board, scope }));
    },
  },
});
