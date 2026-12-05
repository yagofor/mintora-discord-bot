import { admin } from '@mintora/core';
import { casinoOverview, gameStats } from '@mintora/core/casino/index.js';
import { currentLottery, lastDraws } from '@mintora/core/casino/lottery.js';
import { ActionForm } from '@/components/action-form.js';
import { BarsChart } from '@/components/charts.js';
import { SettingsForm } from '@/components/settings-form.js';
import { Badge, Card, Grid, PageHeader, Stat, Table, Tabs } from '@/components/ui.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { can, requireAnyStaff } from '@/lib/session.js';
import { balanceBankrollAction } from './actions.js';

export const dynamic = 'force-dynamic';

const PERIODS = [1, 7, 30];

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:nav.casino') };
}

export default async function CasinoPage({ searchParams }) {
  const member = await requireAnyStaff(['casino.manage', 'economy.view']);
  const params = await searchParams;
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const canManage = can(member, 'casino.manage');
  const days = PERIODS.includes(Number(params.days)) ? Number(params.days) : 7;
  const stats = await gameStats({ days });
  const overview = await casinoOverview();
  const lottery = await currentLottery();
  const draws = await lastDraws(null, 5);
  const names = await admin.namesFor(draws.map((draw) => draw.winnerId));
  const totals = stats.reduce(
    (sum, row) => ({
      rounds: sum.rounds + row.rounds,
      wagered: sum.wagered + row.wagered,
      paid: sum.paid + row.paid,
    }),
    { rounds: 0, wagered: 0n, paid: 0n },
  );
  const profit = totals.wagered - totals.paid;
  const settingsTab = params.settings === 'lottery' ? 'lottery' : 'casino';

  return (
    <>
      <PageHeader
        title={t('panel:casino.title')}
        subtitle={t('panel:casino.subtitle')}
        actions={
          <div className="flex gap-1 rounded-lg border border-line bg-panel p-1 text-sm">
            {PERIODS.map((value) => (
              <a
                key={value}
                href={`/panel/casino?days=${value}`}
                className={`rounded-md px-3 py-1 ${value === days ? 'bg-panel-2 text-ink' : 'text-muted hover:text-ink'}`}
              >
                {t('panel:casino.days', { count: value })}
              </a>
            ))}
          </div>
        }
      />
      <Grid cols={4}>
        <Stat
          label={t('panel:casino.bankroll')}
          value={f.money(overview.bankroll, { short: true })}
          hint={t('panel:casino.max_win', { amount: f.money(overview.maxWin, { short: true }) })}
        />
        <Stat label={t('panel:casino.jackpot')} value={f.money(overview.jackpot, { short: true })} />
        <Stat
          label={t('panel:casino.wagered')}
          value={f.money(totals.wagered, { short: true })}
          hint={t('panel:casino.rounds', { count: f.num(totals.rounds) })}
        />
        <Stat
          label={t('panel:casino.house_profit')}
          value={f.money(profit, { short: true })}
          hint={t('panel:casino.overall_rtp', {
            value: f.pct(totals.wagered > 0n ? Number(totals.paid) / Number(totals.wagered) : 0),
          })}
          tone={profit < 0n ? 'danger' : 'brand'}
        />
      </Grid>

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title={t('panel:casino.games')} className="xl:col-span-2">
          <Table
            rowKey={(row) => row.game}
            columns={[
              { key: 'game', label: t('panel:casino.game'), render: (row) => t(`casino:games.${row.game}`) },
              {
                key: 'rounds',
                label: t('panel:casino.rounds_column'),
                align: 'right',
                render: (row) => f.num(row.rounds),
              },
              {
                key: 'winRate',
                label: t('panel:casino.win_rate'),
                align: 'right',
                render: (row) => f.pct(row.rounds ? row.wins / row.rounds : 0),
              },
              {
                key: 'wagered',
                label: t('panel:casino.wagered'),
                align: 'right',
                render: (row) => f.money(row.wagered, { short: true }),
              },
              {
                key: 'paid',
                label: t('panel:casino.paid'),
                align: 'right',
                render: (row) => f.money(row.paid, { short: true }),
              },
              {
                key: 'rtp',
                label: 'RTP',
                align: 'right',
                render: (row) => (
                  <Badge tone={row.rtp > 1 ? 'danger' : row.rtp > 0.97 ? 'warning' : 'brand'}>
                    {f.pct(row.rtp)}
                  </Badge>
                ),
              },
              {
                key: 'profit',
                label: t('panel:casino.house_profit'),
                align: 'right',
                render: (row) => f.money(row.wagered - row.paid, { short: true }),
              },
            ]}
            rows={stats}
            empty={t('panel:common.no_data')}
          />
        </Card>
        <Card title={t('panel:casino.rtp_chart')}>
          {stats.length ? (
            <BarsChart
              data={stats.map((row) => ({ label: row.game, value: Number((row.rtp * 100).toFixed(2)) }))}
              color="#9b59b6"
              height={240}
              unit="decimal"
              locale={locale}
            />
          ) : (
            <p className="text-sm text-muted">{t('panel:common.no_data')}</p>
          )}
          {canManage ? (
            <div className="mt-4 border-t border-line pt-4">
              <p className="mb-3 text-xs text-muted">{t('panel:casino.balance_hint')}</p>
              <ActionForm
                action={balanceBankrollAction}
                submitLabel={t('panel:casino.balance')}
                tone="neutral"
              />
            </div>
          ) : null}
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title={t('panel:casino.lottery')}>
          {lottery ? (
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">{t('panel:casino.round')}</dt>
                <dd>#{lottery.id}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">{t('panel:casino.tickets')}</dt>
                <dd className="num">{f.num(lottery.totalTickets)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">{t('panel:casino.ticket_price')}</dt>
                <dd className="num">{f.money(lottery.ticketPrice)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">{t('panel:casino.draw')}</dt>
                <dd>{f.ago(lottery.drawAt)}</dd>
              </div>
            </dl>
          ) : (
            <p className="text-sm text-muted">{t('panel:casino.no_lottery')}</p>
          )}
          <h3 className="mt-4 mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
            {t('panel:casino.last_draws')}
          </h3>
          <ul className="space-y-1 text-sm">
            {draws.map((draw) => (
              <li key={draw.id} className="flex justify-between gap-3">
                <span className="truncate">
                  #{draw.id} ·{' '}
                  {draw.winnerId ? (names[draw.winnerId] ?? draw.winnerId) : t('panel:casino.no_winner')}
                </span>
                <span className="num text-muted">
                  {draw.prize ? f.money(draw.prize, { short: true }) : '—'}
                </span>
              </li>
            ))}
            {!draws.length ? <li className="text-muted">{t('panel:common.no_data')}</li> : null}
          </ul>
        </Card>
        <Card
          title={t('panel:casino.limits')}
          subtitle={canManage ? t('panel:casino.limits_hint') : t('panel:common.read_only')}
          className="xl:col-span-2"
        >
          <Tabs
            items={['casino', 'lottery'].map((key) => ({
              href: `/panel/casino?days=${days}&settings=${key}`,
              label: t(`panel:fields.groups.${key}`),
              active: key === settingsTab,
            }))}
          />
          <SettingsForm group={settingsTab} t={t} canEdit={canManage} />
        </Card>
      </div>
    </>
  );
}
