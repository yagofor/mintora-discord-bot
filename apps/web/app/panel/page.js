import { brand } from '@mintora/config';
import { admin, ledger, monetary, PHASE_ICONS } from '@mintora/core';
import Link from 'next/link';
import { BarsChart, TrendChart } from '@/components/charts.js';
import { LiveFeed } from '@/components/live-feed.js';
import { Badge, Card, Grid, PageHeader, Stat, Table } from '@/components/ui.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { can, requireStaff } from '@/lib/session.js';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:nav.dashboard') };
}

export default async function DashboardPage({ searchParams }) {
  const member = await requireStaff();
  const params = await searchParams;
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const symbol = brand().currencySymbol;
  const stats = await admin.dashboardStats();
  const state = await monetary.getMonetaryState(null, { fresh: true });
  const history = await admin.chartSnapshots({ hours: 24 * 7, points: 120 });
  const audit = await ledger.auditLedger();

  const series = (pick) =>
    history.map((row) => ({ label: f.dayHour(row.takenAt), value: Number(pick(row)) }));
  const hourly = stats.hourly.map((row) => ({ label: f.hour(row.hour), value: row.commands }));
  const pending = [
    { key: 'appeals', count: stats.pending.appeals, href: '/panel/moderation', permission: 'users.ban' },
    { key: 'proposals', count: stats.pending.proposals, href: '/panel/economy', permission: 'economy.view' },
    { key: 'flags', count: stats.pending.flags, href: '/panel/logs?tab=security', permission: 'logs.view' },
    { key: 'tickets', count: stats.pending.tickets, href: '/panel/support', permission: 'support.manage' },
  ].filter((item) => can(member, item.permission));
  const now = Date.now();

  return (
    <>
      <PageHeader
        title={t('panel:dashboard.title', { name: member.username })}
        subtitle={t('panel:dashboard.subtitle')}
        actions={
          <Badge tone={audit.ok ? 'brand' : 'danger'}>
            {audit.ok
              ? t('panel:dashboard.ledger_ok')
              : t('panel:dashboard.ledger_broken', { diff: f.num(audit.difference) })}
          </Badge>
        }
      />
      {params.denied ? (
        <p
          role="alert"
          className="mb-6 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning"
        >
          {t('panel:errors.denied_page', { permission: params.denied })}
        </p>
      ) : null}

      <Grid cols={4}>
        <Stat
          label={t('panel:dashboard.players')}
          value={f.num(stats.users)}
          hint={t('panel:dashboard.new_today', { count: stats.new24h })}
        />
        <Stat
          label={t('panel:dashboard.active_24h')}
          value={f.num(stats.active24h)}
          hint={t('panel:dashboard.guilds', { count: stats.guilds })}
        />
        <Stat
          label={t('panel:dashboard.commands_24h')}
          value={f.num(stats.commands24h)}
          hint={t('panel:dashboard.failed', { count: stats.failed24h, errors: stats.errors24h })}
          tone={stats.failed24h > stats.commands24h * 0.05 ? 'danger' : undefined}
        />
        <Stat
          label={t('panel:dashboard.transactions_24h')}
          value={f.num(stats.tx24h)}
          hint={t('panel:dashboard.volume', { amount: f.money(stats.volume24h, { short: true }) })}
        />
        <Stat
          label={t('panel:economy.supply')}
          value={f.money(state.totalSupply, { short: true })}
          hint={t('panel:economy.reserve_value', { value: f.pct(state.reserve ?? 0) })}
        />
        <Stat
          label={t('panel:economy.cpi')}
          value={f.dec(state.cpi)}
          hint={`${PHASE_ICONS[state.phase] ?? ''} ${t(`common:phases.${state.phase}`)} · ${t('panel:economy.confidence_value', { value: f.dec(state.confidence) })}`}
        />
        <Stat
          label={t('panel:economy.treasury')}
          value={f.money(state.treasury, { short: true })}
          hint={t('panel:economy.health_value', { value: f.dec(state.health ?? 0) })}
        />
        <Stat
          label={t('panel:dashboard.casino_24h')}
          value={f.money(stats.casino24h.houseProfit, { short: true })}
          hint={t('panel:dashboard.wagered', { amount: f.money(stats.casino24h.wagered, { short: true }) })}
          tone={stats.casino24h.houseProfit < 0n ? 'danger' : 'brand'}
        />
      </Grid>

      {pending.length ? (
        <div className="mt-6 flex flex-wrap gap-3">
          {pending.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              className={`rounded-lg border px-4 py-2 text-sm ${item.count ? 'border-warning/50 bg-warning/10 text-warning' : 'border-line bg-panel text-muted'}`}
            >
              {t(`panel:dashboard.pending.${item.key}`, { count: item.count })}
            </Link>
          ))}
        </div>
      ) : null}

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title={t('panel:dashboard.chart_supply')}>
          {history.length > 1 ? (
            <TrendChart
              data={series((row) => row.totalSupply)}
              unit="money"
              symbol={symbol}
              locale={locale}
            />
          ) : (
            <p className="text-sm text-muted">{t('panel:common.no_data')}</p>
          )}
        </Card>
        <Card title={t('panel:dashboard.chart_cpi')}>
          {history.length > 1 ? (
            <TrendChart
              data={series((row) => row.cpi.toFixed(2))}
              color="#f1b82d"
              unit="decimal"
              locale={locale}
            />
          ) : (
            <p className="text-sm text-muted">{t('panel:common.no_data')}</p>
          )}
        </Card>
        <Card title={t('panel:dashboard.chart_active')}>
          {history.length > 1 ? (
            <TrendChart data={series((row) => row.activeUsers24h)} color="#5b8cff" locale={locale} />
          ) : (
            <p className="text-sm text-muted">{t('panel:common.no_data')}</p>
          )}
        </Card>
        <Card title={t('panel:dashboard.chart_commands')}>
          {hourly.length ? (
            <BarsChart data={hourly} locale={locale} />
          ) : (
            <p className="text-sm text-muted">{t('panel:common.no_data')}</p>
          )}
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title={t('panel:dashboard.live')} className="xl:col-span-2">
          <LiveFeed emptyLabel={t('panel:dashboard.live_empty')} locale={locale} />
        </Card>
        <Card title={t('panel:dashboard.top_commands')}>
          <Table
            columns={[
              { key: 'command', label: t('panel:logs.command'), render: (row) => `/${row.command}` },
              {
                key: 'uses',
                label: t('panel:dashboard.uses'),
                align: 'right',
                render: (row) => f.num(row.uses),
              },
              {
                key: 'latency',
                label: t('panel:dashboard.latency'),
                align: 'right',
                render: (row) => (row.latency === null ? '—' : `${row.latency} ms`),
              },
            ]}
            rows={stats.topCommands}
            empty={t('panel:common.no_data')}
          />
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title={t('panel:dashboard.shards')}>
          <Table
            columns={[
              { key: 'shardId', label: '#', render: (row) => row.shardId },
              {
                key: 'status',
                label: t('panel:common.status'),
                render: (row) => {
                  const stale = now - new Date(row.updatedAt).getTime() > 3 * 60_000;
                  return (
                    <Badge tone={stale ? 'danger' : row.status === 'ready' ? 'brand' : 'warning'}>
                      {stale ? t('panel:dashboard.stale') : row.status}
                    </Badge>
                  );
                },
              },
              {
                key: 'guilds',
                label: t('panel:dashboard.guilds_column'),
                align: 'right',
                render: (row) => f.num(row.guilds),
              },
              { key: 'ping', label: 'Ping', align: 'right', render: (row) => `${row.ping} ms` },
              { key: 'memoryMb', label: 'RAM', align: 'right', render: (row) => `${row.memoryMb} MB` },
              { key: 'updatedAt', label: t('panel:common.updated'), render: (row) => f.ago(row.updatedAt) },
            ]}
            rows={stats.shards}
            empty={t('panel:dashboard.no_shards')}
          />
        </Card>
        <Card title={t('panel:dashboard.jobs')}>
          <Table
            columns={[
              {
                key: 'name',
                label: t('panel:common.name'),
                render: (row) => <span className="font-mono text-xs">{row.name}</span>,
              },
              {
                key: 'lastRunAt',
                label: t('panel:dashboard.last_run'),
                render: (row) => f.ago(row.lastRunAt),
              },
              {
                key: 'lastDurationMs',
                label: t('panel:dashboard.duration'),
                align: 'right',
                render: (row) => (row.lastDurationMs === null ? '—' : `${f.num(row.lastDurationMs)} ms`),
              },
              {
                key: 'failures',
                label: t('panel:dashboard.failures'),
                align: 'right',
                render: (row) =>
                  row.lastError ? (
                    <span title={row.lastError} className="text-danger">
                      {f.num(row.failures)} ⚠
                    </span>
                  ) : (
                    f.num(row.failures)
                  ),
              },
            ]}
            rows={stats.jobs}
            empty={t('panel:dashboard.no_jobs')}
          />
        </Card>
      </div>
    </>
  );
}
