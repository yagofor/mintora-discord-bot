import { monetary } from '@mintora/core';
import { itemName } from '@mintora/core/items/index.js';
import { marketBoard } from '@mintora/core/market/index.js';
import { candles } from '@mintora/core/stocks/engine.js';
import { listCompanies } from '@mintora/core/stocks/trading.js';
import { Sparkline, TrendChart } from '@/components/charts.js';
import { SiteFooter, SiteNav } from '@/components/site-nav.js';
import { Card, Grid, Stat, Tabs } from '@/components/ui.js';
import { withParams } from '@/lib/filters.js';
import { plain, webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { ensureInit } from '@/lib/init.js';

export const dynamic = 'force-dynamic';

const CATEGORIES = ['resource', 'material', 'food'];

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:markets.title') };
}

function Change({ value, f }) {
  const tone = value > 0.0005 ? 'text-brand' : value < -0.0005 ? 'text-danger' : 'text-muted';
  return (
    <span className={`num font-semibold ${tone}`}>
      {value > 0.0005 ? '▲' : value < -0.0005 ? '▼' : '•'} {f.pct(Math.abs(value))}
    </span>
  );
}

export default async function MarketsPage({ searchParams }) {
  await ensureInit();
  const params = await searchParams;
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const category = CATEGORIES.includes(params.category) ? params.category : 'resource';

  const companies = await listCompanies();
  const listed = companies.filter((company) => company.listed !== false);
  const series = new Map(
    await Promise.all(
      listed.map(async (company) => [
        company.ticker,
        (await candles(null, company.ticker, 24 * 7).catch(() => [])).map((row) => ({
          at: row.bucket,
          close: row.close,
        })),
      ]),
    ),
  );
  const stocks = listed
    .filter((company) => company.kind !== 'commodity')
    .map((company) => ({ company, change: company.prevClose ? company.price / company.prevClose - 1 : 0 }));
  const gold = listed.find((company) => company.kind === 'commodity');
  const goldChange = gold?.prevClose ? gold.price / gold.prevClose - 1 : 0;
  const index = stocks.length ? stocks.reduce((sum, entry) => sum + entry.change, 0) / stocks.length : 0;
  const ranked = [...stocks].sort((a, b) => b.change - a.change);

  const board = await marketBoard(category);
  const state = monetary.monetarySnapshot();
  const goldSeries = plain(
    (series.get(gold?.ticker) ?? []).map((row) => ({
      label: f.dayHour(row.at),
      value: Number(row.close.toFixed(2)),
    })),
  );

  return (
    <>
      <SiteNav t={t} locale={locale} />
      <main className="mx-auto max-w-6xl px-4 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">{t('panel:markets.title')}</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">{t('panel:markets.subtitle')}</p>

        <div className="mt-6">
          <Grid cols={4}>
            <Stat
              label={t('panel:markets.index')}
              value={`${index >= 0 ? '▲' : '▼'} ${f.pct(Math.abs(index))}`}
              hint={t('panel:markets.index_hint', { count: stocks.length })}
              tone={index >= 0 ? 'brand' : 'danger'}
            />
            {ranked[0] ? (
              <Stat
                label={t('panel:markets.top_gainer')}
                value={`${ranked[0].company.emoji} ${ranked[0].company.ticker}`}
                hint={`${ranked[0].change >= 0 ? '▲' : '▼'} ${f.pct(Math.abs(ranked[0].change))}`}
                tone="brand"
              />
            ) : null}
            {ranked.at(-1) ? (
              <Stat
                label={t('panel:markets.top_loser')}
                value={`${ranked.at(-1).company.emoji} ${ranked.at(-1).company.ticker}`}
                hint={`${ranked.at(-1).change >= 0 ? '▲' : '▼'} ${f.pct(Math.abs(ranked.at(-1).change))}`}
                tone="danger"
              />
            ) : null}
            <Stat
              label={t('panel:markets.cpi')}
              value={f.dec(state.cpi)}
              hint={t(`common:phases.${state.phase}`)}
            />
          </Grid>
        </div>

        <h2 className="mt-10 text-xl font-semibold">📈 {t('panel:markets.exchange')}</h2>
        <p className="mt-1 text-sm text-muted">{t('panel:markets.exchange_hint')}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {stocks.map(({ company, change }) => (
            <div key={company.ticker} className="rounded-xl border border-line bg-panel p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-sm font-semibold">
                    {company.emoji} {company.ticker}
                  </p>
                  <p className="truncate text-xs text-muted">
                    {company.name} · {company.sector}
                  </p>
                </div>
                <Change value={change} f={f} />
              </div>
              <div className="mt-3 flex items-end justify-between gap-3">
                <div>
                  <p className="num text-xl font-semibold">{f.money(Math.round(company.price))}</p>
                  <p className="text-xs text-muted">
                    {t('panel:markets.cap')}{' '}
                    {f.money(company.price * Number(company.totalShares ?? 0), { short: true })}
                  </p>
                </div>
                <Sparkline points={plain((series.get(company.ticker) ?? []).map((row) => row.close))} />
              </div>
            </div>
          ))}
        </div>

        {gold ? (
          <div className="mt-6">
            <Card
              title={`${gold.emoji} ${t('panel:markets.gold')}`}
              subtitle={t('panel:markets.gold_hint')}
              actions={
                <span className="flex items-center gap-3">
                  <span className="num text-lg font-semibold">{f.money(Math.round(gold.price))} / g</span>
                  <Change value={goldChange} f={f} />
                </span>
              }
            >
              <TrendChart data={goldSeries} color="#e2a023" unit="decimal" locale={locale} height={200} />
            </Card>
          </div>
        ) : null}

        <h2 className="mt-10 text-xl font-semibold">🏪 {t('panel:markets.city')}</h2>
        <p className="mt-1 text-sm text-muted">{t('panel:markets.city_hint')}</p>
        <div className="mt-4">
          <Tabs
            items={CATEGORIES.map((key) => ({
              href: withParams('/markets', { category: key }),
              label: t(`work:market.categories.${key}`),
              active: key === category,
            }))}
          />
        </div>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {board.map(({ item, unit, change, stock, points }) => (
            <div
              key={item.key}
              className="flex items-center gap-3 rounded-xl border border-line bg-panel p-3"
            >
              <span className="text-2xl" aria-hidden>
                {item.emoji}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{itemName(item, t)}</p>
                <p className="text-xs text-muted">
                  <span className="num font-semibold text-ink">{f.money(Math.max(1, Math.round(unit)))}</span>{' '}
                  · {t('panel:markets.stock', { stock: f.compact(stock) })}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <Change value={change} f={f} />
                <Sparkline points={plain(points ?? [])} width={88} height={28} />
              </div>
            </div>
          ))}
        </div>
      </main>
      <SiteFooter t={t} />
    </>
  );
}
