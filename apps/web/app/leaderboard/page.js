import { BOARD_ICONS, BOARDS, leaderboardPage } from '@mintora/core/leaderboards/index.js';
import Link from 'next/link';
import { SiteFooter, SiteNav } from '@/components/site-nav.js';
import { Card, Tabs } from '@/components/ui.js';
import { pageOf, withParams } from '@/lib/filters.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { ensureInit } from '@/lib/init.js';

export const dynamic = 'force-dynamic';

const MONEY_BOARDS = new Set(['networth', 'wallet', 'weekly', 'casino', 'portfolio']);

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:leaderboard.title') };
}

export default async function LeaderboardPage({ searchParams }) {
  await ensureInit();
  const params = await searchParams;
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const board = BOARDS.includes(params.board) ? params.board : 'networth';
  const page = pageOf(params.page);
  const data = await leaderboardPage(board, { page });
  const value = (entry) => {
    if (MONEY_BOARDS.has(board)) return f.money(entry.value);
    if (board === 'level')
      return `${entry.prestige ? `⭐${entry.prestige} · ` : ''}${t('panel:leaderboard.level', { level: entry.value })}`;
    return f.num(entry.value);
  };
  return (
    <>
      <SiteNav t={t} locale={locale} />
      <main className="mx-auto max-w-4xl px-4 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">{t('panel:leaderboard.title')}</h1>
        <p className="mt-2 text-sm text-muted">
          {t('panel:leaderboard.subtitle', { time: f.ago(data.updatedAt) })}
        </p>
        <div className="mt-6">
          <Tabs
            items={BOARDS.map((key) => ({
              href: withParams('/leaderboard', { board: key }),
              label: `${BOARD_ICONS[key]} ${t(`progress:leaderboard.boards.${key}`)}`,
              active: key === board,
            }))}
          />
        </div>
        <Card>
          <ol className="divide-y divide-line/60">
            {data.entries.map((entry) => (
              <li key={entry.userId} className="flex items-center justify-between gap-4 py-2.5">
                <span className="flex min-w-0 items-center gap-3">
                  <span
                    className={`num w-10 text-right font-semibold ${entry.rank <= 3 ? 'text-warning' : 'text-muted'}`}
                  >
                    {entry.rank <= 3 ? ['🥇', '🥈', '🥉'][entry.rank - 1] : `#${entry.rank}`}
                  </span>
                  <span className="truncate">{entry.name || entry.userId}</span>
                </span>
                <span className="num shrink-0 font-medium text-brand">{value(entry)}</span>
              </li>
            ))}
            {!data.entries.length ? (
              <li className="py-8 text-center text-sm text-muted">{t('panel:common.no_data')}</li>
            ) : null}
          </ol>
          {data.pages > 1 ? (
            <div className="mt-4 flex items-center justify-between text-sm">
              {page > 1 ? (
                <Link href={withParams('/leaderboard', { board, page: page - 1 })} className="text-brand">
                  ← {t('panel:common.previous')}
                </Link>
              ) : (
                <span />
              )}
              <span className="text-muted">{t('panel:common.page_of', { page, pages: data.pages })}</span>
              {page < data.pages ? (
                <Link href={withParams('/leaderboard', { board, page: page + 1 })} className="text-brand">
                  {t('panel:common.next')} →
                </Link>
              ) : (
                <span />
              )}
            </div>
          ) : null}
        </Card>
      </main>
      <SiteFooter t={t} />
    </>
  );
}
