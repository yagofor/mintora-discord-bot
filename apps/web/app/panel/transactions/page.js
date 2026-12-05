import { admin } from '@mintora/core';
import Link from 'next/link';
import { ActionForm } from '@/components/action-form.js';
import { Pager } from '@/components/pager.js';
import { Badge, Card, inputClass, PageHeader, Table } from '@/components/ui.js';
import { pageOf, transactionFilters, withParams } from '@/lib/filters.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { can, requireAnyStaff } from '@/lib/session.js';
import { reverseAction } from './actions.js';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:nav.transactions') };
}

function Party({ side, t, names }) {
  if (!side) return <span className="text-muted">∅</span>;
  if (side.type === 'system') return <Badge tone="info">{t(`panel:economy.accounts.${side.owner}`)}</Badge>;
  return (
    <Link href={`/panel/users/${side.owner}`} className="hover:text-brand">
      {names[side.owner] ?? side.owner}
      <span className="ml-1 text-xs text-muted">({t(`panel:users.accounts.${side.kind}`)})</span>
    </Link>
  );
}

export default async function TransactionsPage({ searchParams }) {
  const member = await requireAnyStaff(['logs.view', 'economy.view']);
  const params = await searchParams;
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const filters = transactionFilters(params);
  const page = pageOf(params.page);
  const list = await admin.listTransactions({
    ...filters,
    limit: PAGE_SIZE + 1,
    offset: (page - 1) * PAGE_SIZE,
  });
  const hasMore = list.length > PAGE_SIZE;
  const rows = list.slice(0, PAGE_SIZE);
  const types = await admin.transactionTypes();
  const names = await admin.namesFor(
    rows.flatMap((row) => [
      row.from?.type === 'user' ? row.from.owner : null,
      row.to?.type === 'user' ? row.to.owner : null,
    ]),
  );
  const canReverse = can(member, 'economy.mint');
  const kept = { user: params.user, type: params.type, min: params.min, from: params.from, to: params.to };

  return (
    <>
      <PageHeader
        title={t('panel:transactions.title')}
        subtitle={t('panel:transactions.subtitle')}
        actions={
          <a
            href={withParams('/api/export/transactions', kept)}
            className="rounded-lg border border-line bg-panel-2 px-3 py-1.5 text-sm font-medium hover:border-muted"
          >
            ⬇ {t('panel:transactions.export')}
          </a>
        }
      />
      <Card>
        <form method="get" className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-6">
          <input
            name="user"
            defaultValue={params.user ?? ''}
            placeholder={t('panel:transactions.user_id')}
            className={`${inputClass} col-span-2`}
          />
          <select
            name="type"
            defaultValue={params.type ?? ''}
            className={inputClass}
            aria-label={t('panel:common.type')}
          >
            <option value="">{t('panel:transactions.all_types')}</option>
            {types.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
          <input
            name="min"
            defaultValue={params.min ?? ''}
            placeholder={t('panel:transactions.min_amount')}
            className={inputClass}
          />
          <input
            name="from"
            type="date"
            defaultValue={params.from ?? ''}
            aria-label={t('panel:transactions.date_from')}
            className={inputClass}
          />
          <input
            name="to"
            type="date"
            defaultValue={params.to ?? ''}
            aria-label={t('panel:transactions.date_to')}
            className={inputClass}
          />
          <div className="col-span-2 flex gap-2 md:col-span-6">
            <button
              type="submit"
              className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-black hover:bg-brand-2"
            >
              {t('panel:common.filter')}
            </button>
            <Link
              href="/panel/transactions"
              className="rounded-lg px-4 py-2 text-sm text-muted hover:text-ink"
            >
              {t('panel:common.clear')}
            </Link>
          </div>
        </form>
        <Table
          rowKey={(row) => row.id}
          columns={[
            {
              key: 'id',
              label: '#',
              render: (row) => <span className="font-mono text-xs text-muted">{row.id}</span>,
            },
            {
              key: 'createdAt',
              label: t('panel:common.date'),
              render: (row) => <span className="whitespace-nowrap">{f.date(row.createdAt)}</span>,
            },
            {
              key: 'type',
              label: t('panel:common.type'),
              render: (row) => (
                <span className="font-mono text-xs">
                  {row.type}
                  {row.reversedById ? <Badge tone="warning">↩ #{row.reversedById}</Badge> : null}
                </span>
              ),
            },
            {
              key: 'amount',
              label: t('panel:economy.amount'),
              align: 'right',
              render: (row) => f.money(row.amount),
            },
            {
              key: 'from',
              label: t('panel:transactions.from'),
              render: (row) =>
                row.from ? (
                  <Party side={row.from} t={t} names={names} />
                ) : (
                  <Badge tone="danger">{t('panel:transactions.minted')}</Badge>
                ),
            },
            {
              key: 'to',
              label: t('panel:transactions.to'),
              render: (row) =>
                row.to ? (
                  <Party side={row.to} t={t} names={names} />
                ) : (
                  <Badge tone="brand">{t('panel:transactions.burned')}</Badge>
                ),
            },
            {
              key: 'meta',
              label: t('panel:transactions.meta'),
              render: (row) => {
                const text = JSON.stringify(row.meta ?? {});
                return text === '{}' ? (
                  '—'
                ) : (
                  <span className="block max-w-64 truncate font-mono text-xs text-muted" title={text}>
                    {text}
                  </span>
                );
              },
            },
            {
              key: 'reverse',
              label: '',
              render: (row) =>
                canReverse && !row.reversedById && row.type !== 'reversal' && row.from && row.to ? (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-muted hover:text-warning">
                      {t('panel:transactions.reverse')}
                    </summary>
                    <ActionForm
                      action={reverseAction}
                      submitLabel={t('panel:transactions.reverse')}
                      tone="danger"
                      confirm={t('panel:transactions.reverse_are_you_sure')}
                      className="mt-2 w-56"
                    >
                      <input type="hidden" name="transactionId" value={row.id} />
                      <input
                        name="reason"
                        required
                        minLength={3}
                        maxLength={500}
                        placeholder={t('panel:common.reason')}
                        className={inputClass}
                      />
                    </ActionForm>
                  </details>
                ) : null,
            },
          ]}
          rows={rows}
          empty={t('panel:common.no_data')}
        />
        <Pager base="/panel/transactions" params={kept} page={page} hasMore={hasMore} t={t} />
      </Card>
    </>
  );
}
