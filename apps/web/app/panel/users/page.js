import { admin } from '@mintora/core';
import Link from 'next/link';
import { Avatar } from '@/components/avatar.js';
import { Pager } from '@/components/pager.js';
import { Badge, Card, inputClass, PageHeader, Table } from '@/components/ui.js';
import { pageOf } from '@/lib/filters.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { paginate } from '@/lib/pagination.js';
import { requireStaff } from '@/lib/session.js';

export const dynamic = 'force-dynamic';

const SORTS = ['recent', 'networth', 'level', 'new'];
const PAGE_SIZE = 25;

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:nav.users') };
}

export default async function UsersPage({ searchParams }) {
  await requireStaff('users.view');
  const params = await searchParams;
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const query = String(params.q ?? '').slice(0, 64);
  const sort = SORTS.includes(params.sort) ? params.sort : 'recent';
  const requested = pageOf(params.page);
  const first = await admin.searchUsers({
    query,
    sort,
    limit: PAGE_SIZE,
    offset: (requested - 1) * PAGE_SIZE,
  });
  const { page, pages } = paginate(requested, PAGE_SIZE, first.total);

  return (
    <>
      <PageHeader
        title={t('panel:users.title')}
        subtitle={t('panel:users.subtitle', { count: f.num(first.total) })}
      />
      <Card>
        <form method="get" className="mb-4 flex flex-wrap gap-3">
          <input
            name="q"
            defaultValue={query}
            placeholder={t('panel:users.search_placeholder')}
            className={`${inputClass} max-w-md`}
          />
          <select
            name="sort"
            defaultValue={sort}
            className={`${inputClass} w-48`}
            aria-label={t('panel:users.sort')}
          >
            {SORTS.map((key) => (
              <option key={key} value={key}>
                {t(`panel:users.sorts.${key}`)}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-black hover:bg-brand-2"
          >
            {t('panel:common.search')}
          </button>
        </form>
        <Table
          rowKey={(row) => row.id}
          columns={[
            {
              key: 'user',
              label: t('panel:users.user'),
              render: (row) => (
                <Link href={`/panel/users/${row.id}`} className="flex items-center gap-3 hover:text-brand">
                  <Avatar id={row.id} hash={row.avatar} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {row.displayName || row.username || row.id}
                    </span>
                    <span className="block font-mono text-xs text-muted">{row.id}</span>
                  </span>
                </Link>
              ),
            },
            {
              key: 'level',
              label: t('panel:users.level'),
              align: 'right',
              render: (row) => `${row.prestige ? `⭐${row.prestige} · ` : ''}${row.level}`,
            },
            {
              key: 'netWorth',
              label: t('panel:users.net_worth'),
              align: 'right',
              render: (row) => f.money(row.netWorth, { short: true }),
            },
            {
              key: 'status',
              label: t('panel:common.status'),
              render: (row) => (
                <div className="flex flex-wrap gap-1">
                  {row.banned ? <Badge tone="danger">{t('panel:users.banned')}</Badge> : null}
                  {row.frozen ? <Badge tone="warning">{t('panel:users.frozen')}</Badge> : null}
                  {!row.banned && !row.frozen ? <Badge tone="brand">{t('panel:users.ok')}</Badge> : null}
                </div>
              ),
            },
            {
              key: 'lastActiveAt',
              label: t('panel:users.last_active'),
              render: (row) => f.ago(row.lastActiveAt),
            },
            { key: 'createdAt', label: t('panel:users.joined'), render: (row) => f.date(row.createdAt) },
          ]}
          rows={first.users}
          empty={t('panel:users.none')}
        />
        <Pager base="/panel/users" params={{ q: query || undefined, sort }} page={page} pages={pages} t={t} />
      </Card>
    </>
  );
}
