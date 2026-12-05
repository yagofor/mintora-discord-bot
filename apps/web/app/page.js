import { brand } from '@mintora/config';
import { admin, monetary, news, PHASE_ICONS } from '@mintora/core';
import { leaderboardPage } from '@mintora/core/leaderboards/index.js';
import { newsArticle } from '@mintora/discord-ui';
import Link from 'next/link';
import { TrendChart } from '@/components/charts.js';
import { inviteUrl, SiteFooter, SiteNav } from '@/components/site-nav.js';
import { Card, Grid, Stat } from '@/components/ui.js';
import { articleFormatter, plain, webFormatter, webText } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { ensureInit } from '@/lib/init.js';

export const dynamic = 'force-dynamic';

const FEATURES = ['supply', 'careers', 'markets', 'casino', 'progression', 'global'];
const FEATURE_ICONS = {
  supply: '🏦',
  careers: '⚒️',
  markets: '📈',
  casino: '🎰',
  progression: '⭐',
  global: '🌍',
};

export default async function LandingPage() {
  await ensureInit();
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const { botName, currencyName, supportInvite } = brand();
  const state = await monetary.getMonetaryState(null, { fresh: true });
  const stats = await admin.publicStats();
  const history = await admin.chartSnapshots({ hours: 24 * 14, points: 80 });
  const top = await leaderboardPage('networth', { page: 1 }).catch(() => ({ entries: [] }));
  const headlines = await news.latestNews(null, { limit: 6 });
  const latest = history.at(-1);
  const invite = inviteUrl();
  const cpiSeries = plain(
    history.map((row) => ({ label: f.dayHour(row.takenAt), value: Number(row.cpi.toFixed(2)) })),
  );

  return (
    <>
      <SiteNav t={t} locale={locale} />
      <main className="mx-auto max-w-6xl px-4">
        <section className="py-14 md:py-20">
          <p className="text-sm font-medium uppercase tracking-widest text-brand">{t('panel:site.kicker')}</p>
          <h1 className="mt-3 max-w-3xl text-4xl font-semibold tracking-tight md:text-5xl">
            {t('panel:site.title', { bot: botName })}
          </h1>
          <p className="mt-4 max-w-2xl text-lg text-muted">
            {t('panel:site.subtitle', { currency: currencyName })}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {invite ? (
              <a
                href={invite}
                className="rounded-lg bg-brand px-5 py-2.5 font-semibold text-black hover:bg-brand-2"
                rel="noreferrer"
              >
                {t('panel:site.cta_invite')}
              </a>
            ) : null}
            {supportInvite ? (
              <a
                href={supportInvite}
                className="rounded-lg border border-line bg-panel-2 px-5 py-2.5 font-semibold hover:border-muted"
                rel="noreferrer"
              >
                {t('panel:site.cta_support')}
              </a>
            ) : null}
            <Link
              href="/leaderboard"
              className="rounded-lg px-5 py-2.5 font-semibold text-muted hover:text-ink"
            >
              {t('panel:site.cta_leaderboard')} →
            </Link>
          </div>
        </section>

        <section aria-labelledby="live-indicators">
          <h2 id="live-indicators" className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted">
            {t('panel:site.live_title')}
          </h2>
          <Grid cols={4}>
            <Stat
              label={t('panel:economy.supply')}
              value={f.money(state.totalSupply, { short: true })}
              hint={t('panel:site.supply_hint')}
            />
            <Stat
              label={t('panel:economy.cpi')}
              value={f.dec(state.cpi)}
              hint={t('panel:economy.inflation_7d', { value: f.pct(latest?.inflation7d ?? 0) })}
            />
            <Stat
              label={t('panel:economy.policy_rate')}
              value={t('panel:economy.per_day', { value: f.pct(state.policyRate / 100) })}
              hint={t('panel:site.rate_hint')}
            />
            <Stat
              label={t('panel:economy.phase')}
              value={`${PHASE_ICONS[state.phase] ?? ''} ${t(`common:phases.${state.phase}`)}`}
              hint={t('panel:economy.confidence_value', { value: f.dec(state.confidence) })}
            />
            <Stat
              label={t('panel:economy.treasury')}
              value={f.money(state.treasury, { short: true })}
              hint={t('panel:economy.reserve_value', { value: f.pct(state.reserve ?? 0) })}
            />
            <Stat
              label={t('panel:site.players')}
              value={f.num(stats.players)}
              hint={t('panel:site.active_today', { count: stats.active })}
            />
            <Stat label={t('panel:site.servers')} value={f.num(stats.servers)} />
            <Stat label={t('panel:site.transactions_24h')} value={f.num(stats.transactions)} />
          </Grid>
        </section>

        <section className="mt-8 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Card title={t('panel:site.cpi_chart')} className="lg:col-span-2">
            {cpiSeries.length > 1 ? (
              <TrendChart data={cpiSeries} unit="decimal" locale={locale} />
            ) : (
              <p className="text-sm text-muted">{t('panel:common.no_data')}</p>
            )}
          </Card>
          <Card
            title={t('panel:site.richest')}
            actions={
              <Link href="/leaderboard" className="text-xs text-brand hover:underline">
                {t('panel:common.see_all')}
              </Link>
            }
          >
            <ol className="space-y-2 text-sm">
              {top.entries.slice(0, 5).map((entry) => (
                <li key={entry.userId} className="flex justify-between gap-3">
                  <span className="truncate">
                    <span className="num mr-2 text-muted">#{entry.rank}</span>
                    {entry.name || entry.userId}
                  </span>
                  <span className="num text-brand">{f.money(entry.value, { short: true })}</span>
                </li>
              ))}
              {!top.entries.length ? <li className="text-muted">{t('panel:common.no_data')}</li> : null}
            </ol>
          </Card>
        </section>

        <section className="mt-12">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted">
            {t('panel:site.features_title')}
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((key) => (
              <div key={key} className="rounded-xl border border-line bg-panel p-5">
                <div className="text-2xl">{FEATURE_ICONS[key]}</div>
                <h3 className="mt-3 font-semibold">{t(`panel:site.features.${key}.title`)}</h3>
                <p className="mt-1 text-sm text-muted">
                  {t(`panel:site.features.${key}.body`, { currency: currencyName })}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-12">
          <Card title={t('panel:site.news_title')}>
            <ul className="divide-y divide-line/60 text-sm">
              {headlines.map((item) => {
                const article = newsArticle({ t, f: articleFormatter(f) }, item);
                return (
                  <li key={item.id} className="py-3">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium">{webText(article.headline, t('news:a_player'))}</span>
                      <span className="text-xs text-muted">
                        {article.category} · {f.ago(item.createdAt)}
                      </span>
                    </div>
                    {article.lead ? (
                      <p className="mt-1 text-sm text-muted">{webText(article.lead, t('news:a_player'))}</p>
                    ) : null}
                  </li>
                );
              })}
              {!headlines.length ? <li className="py-2 text-muted">{t('panel:common.no_data')}</li> : null}
            </ul>
          </Card>
        </section>
      </main>
      <SiteFooter t={t} />
    </>
  );
}
