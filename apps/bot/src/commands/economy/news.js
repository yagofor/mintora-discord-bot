import { news } from '@mintora/core';
import {
  button,
  card,
  NEWS_ICONS,
  newsArticle,
  newsArticleCard,
  newsHeadline,
  paginationRow,
  row,
  select,
  view,
} from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter } from '../../lib/ui.js';

const PER_PAGE = 6;
const MARKS = { 1: '◽', 2: '🔸', 3: '🔴' };

/** Formats headline params (bigint → money, numbers → rounded). */
export const headline = (ctx, item) => newsHeadline(ctx, item);

/** Plain text for select menu labels (no markdown, no mentions). */
const plain = (text) =>
  String(text)
    .replace(/<@!?\d+>/g, '@')
    .replace(/<a?:\w+:\d+>/g, '')
    .replace(/[*_`~]/g, '')
    .trim();

export async function newsView(ctx, page = 1) {
  const { t, f } = ctx;
  const list = await news.latestNews(null, { limit: 60 });
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  const current = Math.min(Math.max(1, page), pages);
  const slice = list.slice((current - 1) * PER_PAGE, current * PER_PAGE);
  const lines = slice.map((item) => {
    const article = newsArticle(ctx, item);
    const impact = item.impact > 0.001 ? ' 📈' : item.impact < -0.001 ? ' 📉' : '';
    return [
      `${MARKS[article.importance]} ${NEWS_ICONS[item.kind] ?? '📰'} **${article.headline}**${impact}`,
      `-# ${article.category} · ${f.rel(item.createdAt)}${item.ticker ? ` · \`${item.ticker}\`` : ''}`,
    ].join('\n');
  });
  const rows = [];
  if (slice.length)
    rows.push(
      row(
        select({
          id: ctx.id('read', current),
          placeholder: t('news:read_placeholder'),
          options: slice.map((item) => {
            const article = newsArticle(ctx, item);
            return {
              label: plain(article.headline).slice(0, 100) || '—',
              value: String(item.id),
              description: `${t(`news:importance.${article.importance}`)} · ${article.category}`.slice(
                0,
                100,
              ),
              emoji: NEWS_ICONS[item.kind] ?? '📰',
            };
          }),
        }),
      ),
    );
  if (pages > 1)
    rows.push(paginationRow({ page: current, pages, makeId: (p, slot) => ctx.id('page', p, slot) }));
  return view(
    card({
      accent: 'news',
      icon: '📰',
      title: t('news:title', { bot: ctx.brand.botName }),
      subtitle: t('news:subtitle'),
      body: [lines.join('\n') || t('news:empty')],
      rows,
      footer: economyFooter(ctx),
    }),
    { mentions: { users: [] } },
  );
}

export async function articleView(ctx, id, page = 1) {
  const item = await news.getNews(null, id);
  if (!item) return newsView(ctx, page);
  return view(
    newsArticleCard(ctx, item, {
      rows: [[button({ id: ctx.id('page', page, 'b'), label: ctx.t('news:back'), emoji: '↩️' })]],
      footer: economyFooter(ctx),
    }),
    { mentions: { users: [] } },
  );
}

export default defineCommand({
  name: 'news',
  module: 'economy',
  async run(ctx) {
    return ctx.reply(await newsView(ctx));
  },
  components: {
    async page(ctx) {
      return ctx.update(await newsView(ctx, Number(ctx.args[0])));
    },
    async read(ctx) {
      return ctx.update(await articleView(ctx, Number(ctx.values[0]), Number(ctx.args[0]) || 1));
    },
  },
});
