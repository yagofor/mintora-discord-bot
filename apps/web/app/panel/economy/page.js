import { brand } from '@mintora/config';
import { admin, ledger, monetary, money, PHASE_ICONS } from '@mintora/core';
import { economyReport } from '@mintora/core/monetary/report.js';
import { ActionForm } from '@/components/action-form.js';
import { BarsChart, TrendChart } from '@/components/charts.js';
import { SettingsForm } from '@/components/settings-form.js';
import {
  Badge,
  Card,
  Field,
  Grid,
  inputClass,
  KeyValue,
  PageHeader,
  Stat,
  Table,
  Tabs,
} from '@/components/ui.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { can, requireStaff } from '@/lib/session.js';
import { burnAction, decideProposalAction, mintAction } from './actions.js';

export const dynamic = 'force-dynamic';

const SETTINGS_TABS = ['taxes', 'rewards', 'monetary', 'bank', 'loans', 'transfers', 'xp'];

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:nav.economy') };
}

export default async function EconomyPage({ searchParams }) {
  const member = await requireStaff('economy.view');
  const params = await searchParams;
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const symbol = brand().currencySymbol;
  const report = await economyReport({ hours: 24 * 30 });
  const { state } = report;
  const proposals = await admin.listProposals({ status: 'pending' });
  const events = await admin.listSupplyEvents({ limit: 25 });
  const wealth = await admin.wealthDistribution();
  const audit = await ledger.auditLedger();
  const names = await admin.namesFor([
    ...events.map((row) => row.actorId),
    ...wealth.top.map((row) => row.id),
  ]);
  const canMint = can(member, 'economy.mint');
  const canSettings = can(member, 'economy.settings');
  const tab = SETTINGS_TABS.includes(params.settings) ? params.settings : 'taxes';

  const previewAmount = params.preview ? money.parseAmount(String(params.preview)) : null;
  const preview = canMint && previewAmount ? await monetary.previewMint(previewAmount) : null;
  const latest = report.latest;
  const history = report.history;
  const series = (pick) => history.map((row) => ({ label: f.day(row.takenAt), value: Number(pick(row)) }));

  return (
    <>
      <PageHeader title={t('panel:economy.title')} subtitle={t('panel:economy.subtitle')} />
      <Grid cols={4}>
        <Stat
          label={t('panel:economy.supply')}
          value={f.money(state.totalSupply, { short: true })}
          hint={t('panel:economy.supply_30d', { value: f.pct(report.supplyChange30d) })}
        />
        <Stat
          label={t('panel:economy.circulating')}
          value={f.money(report.circulating, { short: true })}
          hint={t('panel:economy.velocity', { value: f.dec(latest?.velocity ?? 0) })}
        />
        <Stat
          label={t('panel:economy.treasury')}
          value={f.money(state.treasury, { short: true })}
          hint={t('panel:economy.reserve_value', { value: f.pct(state.reserve ?? 0) })}
        />
        <Stat
          label={t('panel:economy.health')}
          value={`×${f.dec(state.health ?? 0)}`}
          hint={t('panel:economy.health_hint')}
          tone={(state.reserve ?? 1) < 0.08 ? 'danger' : undefined}
        />
        <Stat
          label={t('panel:economy.cpi')}
          value={f.dec(state.cpi)}
          hint={t('panel:economy.inflation_7d', { value: f.pct(latest?.inflation7d ?? 0) })}
        />
        <Stat
          label={t('panel:economy.wage_index')}
          value={f.dec(state.wageIndex)}
          hint={t('panel:economy.real_wage', { value: f.dec((state.wageIndex / state.cpi) * 100) })}
        />
        <Stat
          label={t('panel:economy.policy_rate')}
          value={t('panel:economy.per_day', { value: f.pct(state.policyRate / 100) })}
          hint={t('panel:economy.deposit_loan', {
            deposit: f.pct((report.rates?.deposit ?? 0) / 100),
            loan: f.pct((report.rates?.loanBase ?? 0) / 100),
          })}
        />
        <Stat
          label={t('panel:economy.phase')}
          value={`${PHASE_ICONS[state.phase] ?? ''} ${t(`common:phases.${state.phase}`)}`}
          hint={`${t('panel:economy.confidence_value', { value: f.dec(state.confidence) })} · Gini ${f.dec(latest?.gini ?? 0)}`}
        />
      </Grid>

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title={t('panel:economy.chart_cpi')}>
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
        <Card title={t('panel:economy.chart_treasury')}>
          {history.length > 1 ? (
            <TrendChart data={series((row) => row.treasury)} unit="money" symbol={symbol} locale={locale} />
          ) : (
            <p className="text-sm text-muted">{t('panel:common.no_data')}</p>
          )}
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card
          title={t('panel:economy.mint_title')}
          subtitle={t('panel:economy.mint_subtitle')}
          className="xl:col-span-2"
        >
          {canMint ? (
            <div className="space-y-5">
              <form method="get" className="flex flex-wrap items-end gap-3">
                <Field label={t('panel:economy.amount')}>
                  <input
                    name="preview"
                    defaultValue={params.preview ?? ''}
                    placeholder="50m"
                    className={`${inputClass} w-48`}
                    required
                  />
                </Field>
                <button
                  type="submit"
                  className="rounded-lg border border-line bg-panel-2 px-4 py-2 text-sm font-semibold hover:border-muted"
                >
                  {t('panel:economy.preview')}
                </button>
              </form>
              {params.preview && !preview ? (
                <p className="text-sm text-danger">{t('errors:invalid_amount')}</p>
              ) : null}
              {preview ? (
                <div className="rounded-lg border border-warning/40 bg-warning/5 p-4">
                  <h3 className="mb-3 text-sm font-semibold text-warning">
                    {t('panel:economy.preview_title', { amount: f.money(preview.amount) })}
                  </h3>
                  <KeyValue
                    items={[
                      [
                        t('panel:economy.preview_supply'),
                        `${f.money(state.totalSupply, { short: true })} → ${f.money(preview.supplyAfter, { short: true })} (+${f.pct(preview.ratioOfSupply)})`,
                      ],
                      [
                        t('panel:economy.preview_cpi'),
                        `${f.dec(preview.cpiBefore)} → ${f.dec(preview.cpiImmediate)} → ${f.dec(preview.cpiLongRun)}`,
                      ],
                      [t('panel:economy.preview_inflation'), f.pct(preview.inflationEstimate)],
                      [
                        t('panel:economy.preview_confidence'),
                        `${f.dec(preview.confidenceBefore)} → ${f.dec(preview.confidenceAfter)}`,
                      ],
                      [
                        t('panel:economy.preview_rate'),
                        `${f.pct(preview.policyRateBefore / 100)} → ${f.pct(preview.policyRateAfter / 100)}`,
                      ],
                      [t('panel:economy.preview_wages'), `−${f.pct(Math.max(0, preview.realWageLoss))}`],
                      [t('panel:economy.preview_savings'), `−${f.pct(Math.max(0, preview.savingsLoss))}`],
                      [
                        t('panel:economy.preview_gold'),
                        `${preview.goldPriceChange >= 0 ? '+' : ''}${f.pct(preview.goldPriceChange)}`,
                      ],
                    ]}
                  />
                  <ActionForm
                    action={mintAction}
                    submitLabel={t('panel:economy.mint_confirm', {
                      amount: f.money(preview.amount, { short: true }),
                    })}
                    tone="danger"
                    confirm={t('panel:economy.mint_are_you_sure', { amount: f.money(preview.amount) })}
                    className="mt-4"
                  >
                    <input type="hidden" name="amount" value={preview.amount.toString()} />
                    <Field label={t('panel:common.reason')} hint={t('panel:economy.mint_public')}>
                      <input name="reason" required minLength={3} maxLength={300} className={inputClass} />
                    </Field>
                  </ActionForm>
                </div>
              ) : null}
              <div className="border-t border-line pt-5">
                <h3 className="mb-3 text-sm font-semibold">{t('panel:economy.burn_title')}</h3>
                <ActionForm
                  action={burnAction}
                  submitLabel={t('panel:economy.burn')}
                  tone="neutral"
                  confirm={t('panel:economy.burn_are_you_sure')}
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label={t('panel:economy.amount')}>
                      <input name="amount" required placeholder="10m" className={inputClass} />
                    </Field>
                    <Field label={t('panel:common.reason')}>
                      <input name="reason" required minLength={3} maxLength={300} className={inputClass} />
                    </Field>
                  </div>
                </ActionForm>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted">{t('panel:errors.forbidden')}</p>
          )}
        </Card>
        <Card
          title={t('panel:economy.system_accounts')}
          actions={
            <Badge tone={audit.ok ? 'brand' : 'danger'}>
              {audit.ok
                ? t('panel:dashboard.ledger_ok')
                : t('panel:dashboard.ledger_broken', { diff: f.num(audit.difference) })}
            </Badge>
          }
        >
          <KeyValue
            single
            items={[
              ...Object.entries(report.system)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([key, balance]) => [
                  t(`panel:economy.accounts.${key}`),
                  f.money(balance, { short: true }),
                ]),
              [t('panel:economy.escrow_obligations'), f.money(audit.escrowObligations, { short: true })],
            ]}
          />
        </Card>
      </div>

      <Card
        title={t('panel:economy.proposals')}
        subtitle={t('panel:economy.proposals_hint')}
        className="mt-6"
      >
        <Table
          columns={[
            { key: 'id', label: '#' },
            {
              key: 'kind',
              label: t('panel:common.type'),
              render: (row) => <Badge tone="info">{row.kind}</Badge>,
            },
            {
              key: 'amount',
              label: t('panel:economy.amount'),
              align: 'right',
              render: (row) => f.money(row.amount),
            },
            { key: 'reason', label: t('panel:common.reason'), render: (row) => row.reason ?? '—' },
            { key: 'createdAt', label: t('panel:common.created'), render: (row) => f.ago(row.createdAt) },
            {
              key: 'actions',
              label: '',
              render: (row) =>
                canMint ? (
                  <div className="flex gap-2">
                    <ActionForm
                      action={decideProposalAction}
                      submitLabel={t('panel:common.approve')}
                      confirm={t('panel:economy.approve_are_you_sure')}
                    >
                      <input type="hidden" name="id" value={row.id} />
                      <input type="hidden" name="decision" value="approve" />
                    </ActionForm>
                    <ActionForm
                      action={decideProposalAction}
                      submitLabel={t('panel:common.reject')}
                      tone="neutral"
                    >
                      <input type="hidden" name="id" value={row.id} />
                      <input type="hidden" name="decision" value="reject" />
                    </ActionForm>
                  </div>
                ) : null,
            },
          ]}
          rows={proposals}
          empty={t('panel:economy.no_proposals')}
        />
      </Card>

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title={t('panel:economy.supply_events')} className="xl:col-span-2">
          <Table
            columns={[
              { key: 'createdAt', label: t('panel:common.date'), render: (row) => f.date(row.createdAt) },
              {
                key: 'kind',
                label: t('panel:common.type'),
                render: (row) => (
                  <Badge tone={row.kind === 'burn' ? 'brand' : row.kind === 'mint' ? 'danger' : 'info'}>
                    {row.kind}
                  </Badge>
                ),
              },
              {
                key: 'amount',
                label: t('panel:economy.amount'),
                align: 'right',
                render: (row) => f.money(row.amount, { short: true }),
              },
              {
                key: 'cpi',
                label: t('panel:economy.cpi'),
                align: 'right',
                render: (row) => (row.cpiBefore ? `${f.dec(row.cpiBefore)} → ${f.dec(row.cpiAfter)}` : '—'),
              },
              {
                key: 'actor',
                label: t('panel:common.actor'),
                render: (row) =>
                  row.actorId ? (names[row.actorId] ?? row.actorId) : t('panel:common.system'),
              },
              { key: 'reason', label: t('panel:common.reason'), render: (row) => row.reason || '—' },
            ]}
            rows={events}
            empty={t('panel:common.no_data')}
          />
        </Card>
        <Card title={t('panel:economy.wealth')}>
          <BarsChart data={wealth.buckets} color="#3eb489" height={180} locale={locale} />
          <ol className="mt-4 space-y-1 text-sm">
            {wealth.top.map((row, index) => (
              <li key={row.id} className="flex justify-between gap-3">
                <a href={`/panel/users/${row.id}`} className="truncate hover:text-brand">
                  <span className="num mr-2 text-muted">#{index + 1}</span>
                  {names[row.id] ?? row.id}
                </a>
                <span className="num">{f.money(row.netWorth, { short: true })}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <Card
        title={t('panel:economy.settings')}
        subtitle={canSettings ? t('panel:economy.settings_hint') : t('panel:common.read_only')}
        className="mt-6"
      >
        <Tabs
          items={SETTINGS_TABS.map((key) => ({
            href: `/panel/economy?settings=${key}`,
            label: t(`panel:fields.groups.${key}`),
            active: key === tab,
          }))}
        />
        <SettingsForm group={tab} t={t} canEdit={canSettings} />
      </Card>
    </>
  );
}
