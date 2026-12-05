import { admin, items, monetary } from '@mintora/core';
import { marketBoard } from '@mintora/core/market/index.js';
import { ActionForm } from '@/components/action-form.js';
import { SettingsForm } from '@/components/settings-form.js';
import { Badge, Card, PageHeader, Table, Tabs } from '@/components/ui.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { can, requireAnyStaff } from '@/lib/session.js';
import { haltAction, ipoAction } from './actions.js';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:nav.market') };
}

const change = (f, value) => (
  <span className={value > 0 ? 'text-brand' : value < 0 ? 'text-danger' : 'text-muted'}>
    {value > 0 ? '▲' : value < 0 ? '▼' : '•'} {f.pct(Math.abs(value))}
  </span>
);

export default async function MarketPage({ searchParams }) {
  const member = await requireAnyStaff(['market.manage', 'economy.view']);
  const params = await searchParams;
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const canManage = can(member, 'market.manage');
  const companies = await admin.listCompaniesAdmin();
  const board = (await marketBoard()).sort(
    (a, b) => a.item.category.localeCompare(b.item.category) || a.item.key.localeCompare(b.item.key),
  );
  const now = Date.now();
  const cpi = monetary.monetarySnapshot().cpi;
  const settingsTab = params.settings === 'market' ? 'market' : 'stocks';

  return (
    <>
      <PageHeader title={t('panel:market.title')} subtitle={t('panel:market.subtitle')} />
      <Card title={t('panel:market.exchange')}>
        <Table
          rowKey={(row) => row.ticker}
          columns={[
            {
              key: 'ticker',
              label: t('panel:market.ticker'),
              render: (row) => (
                <span>
                  {row.emoji} <span className="font-mono font-semibold">{row.ticker}</span>
                  <span className="block text-xs text-muted">
                    {row.name} · {row.sector}
                  </span>
                </span>
              ),
            },
            {
              key: 'price',
              label: t('panel:market.price'),
              align: 'right',
              render: (row) => f.dec((row.price * cpi) / 100),
            },
            {
              key: 'change',
              label: t('panel:market.change'),
              align: 'right',
              render: (row) => change(f, row.prevClose ? row.price / row.prevClose - 1 : 0),
            },
            {
              key: 'sentiment',
              label: t('panel:market.sentiment'),
              align: 'right',
              render: (row) => f.dec(row.sentiment),
            },
            {
              key: 'volatility',
              label: t('panel:market.volatility'),
              align: 'right',
              render: (row) => f.pct(row.volatility),
            },
            {
              key: 'dividend',
              label: t('panel:market.dividend'),
              align: 'right',
              render: (row) => f.pct(row.dividendYield),
            },
            {
              key: 'float',
              label: t('panel:market.float'),
              align: 'right',
              render: (row) => `${f.compact(row.floatShares)} / ${f.compact(row.totalShares)}`,
            },
            {
              key: 'status',
              label: t('panel:common.status'),
              render: (row) => {
                if (row.haltedUntil && new Date(row.haltedUntil).getTime() > now)
                  return (
                    <Badge tone="danger">
                      {t('panel:market.halted_until', { time: f.ago(row.haltedUntil) })}
                    </Badge>
                  );
                if (row.ipo && !row.listed)
                  return <Badge tone="warning">IPO · {f.ago(row.ipo.endsAt)}</Badge>;
                return row.listed ? (
                  <Badge tone="brand">{t('panel:market.listed')}</Badge>
                ) : (
                  <Badge>{t('panel:market.unlisted')}</Badge>
                );
              },
            },
            {
              key: 'actions',
              label: '',
              render: (row) => {
                if (!canManage) return null;
                const halted = row.haltedUntil && new Date(row.haltedUntil).getTime() > now;
                if (!row.listed && !row.ipo)
                  return (
                    <ActionForm
                      action={ipoAction}
                      submitLabel={t('panel:market.start_ipo')}
                      confirm={t('panel:market.ipo_are_you_sure', { ticker: row.ticker })}
                    >
                      <input type="hidden" name="ticker" value={row.ticker} />
                    </ActionForm>
                  );
                if (!row.listed) return null;
                return (
                  <ActionForm
                    action={haltAction}
                    submitLabel={halted ? t('panel:market.resume') : t('panel:market.halt')}
                    tone={halted ? 'brand' : 'neutral'}
                  >
                    <input type="hidden" name="ticker" value={row.ticker} />
                    <input type="hidden" name="minutes" value={halted ? 0 : 30} />
                  </ActionForm>
                );
              },
            },
          ]}
          rows={companies}
          empty={t('panel:common.no_data')}
        />
      </Card>

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card
          title={t('panel:market.city_market')}
          subtitle={t('panel:market.city_market_hint')}
          className="xl:col-span-2"
        >
          <div className="max-h-[32rem] overflow-y-auto">
            <Table
              rowKey={(row) => row.item.key}
              columns={[
                {
                  key: 'item',
                  label: t('panel:users.item'),
                  render: (row) => `${row.item.emoji} ${items.itemName(row.item, t)}`,
                },
                { key: 'category', label: t('panel:items.category'), render: (row) => row.item.category },
                {
                  key: 'unit',
                  label: t('panel:market.unit_price'),
                  align: 'right',
                  render: (row) => f.money(row.unit),
                },
                {
                  key: 'multiplier',
                  label: t('panel:market.multiplier'),
                  align: 'right',
                  render: (row) => `×${f.dec(row.multiplier)}`,
                },
                {
                  key: 'stock',
                  label: t('panel:market.stock'),
                  align: 'right',
                  render: (row) => f.num(row.stock),
                },
                { key: 'change', label: '24h', align: 'right', render: (row) => change(f, row.change) },
              ]}
              rows={board}
              empty={t('panel:common.no_data')}
            />
          </div>
        </Card>
        <Card
          title={t('panel:market.settings')}
          subtitle={canManage ? undefined : t('panel:common.read_only')}
        >
          <Tabs
            items={['stocks', 'market'].map((key) => ({
              href: `/panel/market?settings=${key}`,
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
