import { admin } from '@mintora/core';
import { ActionForm } from '@/components/action-form.js';
import { Pager } from '@/components/pager.js';
import { Badge, Card, Field, inputClass, PageHeader, Table } from '@/components/ui.js';
import { pageOf } from '@/lib/filters.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { paginate } from '@/lib/pagination.js';
import { requireStaff } from '@/lib/session.js';
import { blacklistAction, unblacklistAction } from './actions.js';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:nav.guilds') };
}

export default async function GuildsPage({ searchParams }) {
  await requireStaff('guilds.manage');
  const params = await searchParams;
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const query = String(params.q ?? '')
    .trim()
    .slice(0, 64);
  const showLeft = params.left === '1';
  const requested = pageOf(params.page);
  const { guilds, total } = await admin.listGuilds({
    query,
    active: !showLeft,
    limit: PAGE_SIZE,
    offset: (requested - 1) * PAGE_SIZE,
  });
  const { page, pages } = paginate(requested, PAGE_SIZE, total);
  const blacklist = await admin.listBlacklist();
  const names = await admin.namesFor(blacklist.map((row) => row.moderatorId));

  return (
    <>
      <PageHeader
        title={t('panel:guilds.title')}
        subtitle={t('panel:guilds.subtitle', { count: f.num(total) })}
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <form method="get" className="mb-4 flex flex-wrap items-center gap-3">
            <input
              name="q"
              defaultValue={query}
              placeholder={t('panel:guilds.search')}
              className={`${inputClass} max-w-xs`}
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="left"
                value="1"
                defaultChecked={showLeft}
                className="accent-brand"
              />{' '}
              {t('panel:guilds.show_left')}
            </label>
            <button
              type="submit"
              className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-black hover:bg-brand-2"
            >
              {t('panel:common.search')}
            </button>
          </form>
          <Table
            rowKey={(row) => row.guildId}
            columns={[
              {
                key: 'name',
                label: t('panel:common.name'),
                render: (row) => (
                  <span>
                    {row.name ?? '—'}
                    <span className="block font-mono text-xs text-muted">{row.guildId}</span>
                  </span>
                ),
              },
              {
                key: 'members',
                label: t('panel:guilds.members'),
                align: 'right',
                render: (row) => (row.memberCount === null ? '—' : f.num(row.memberCount)),
              },
              {
                key: 'players',
                label: t('panel:guilds.players'),
                align: 'right',
                render: (row) => f.num(row.players),
              },
              { key: 'locale', label: t('panel:users.locale'), render: (row) => row.locale ?? '—' },
              {
                key: 'modules',
                label: t('panel:guilds.disabled_modules'),
                render: (row) => (row.disabledModules?.length ? row.disabledModules.join(', ') : '—'),
              },
              { key: 'joinedAt', label: t('panel:guilds.joined'), render: (row) => f.date(row.joinedAt) },
              {
                key: 'status',
                label: t('panel:common.status'),
                render: (row) =>
                  row.active ? (
                    <Badge tone="brand">{t('panel:guilds.active')}</Badge>
                  ) : (
                    <Badge>{t('panel:guilds.left')}</Badge>
                  ),
              },
            ]}
            rows={guilds}
            empty={t('panel:common.no_data')}
          />
          <Pager
            base="/panel/guilds"
            params={{ q: query || undefined, left: showLeft ? '1' : undefined }}
            page={page}
            pages={pages}
            t={t}
          />
        </Card>
        <div className="space-y-4">
          <Card title={t('panel:guilds.blacklist_add')}>
            <ActionForm
              action={blacklistAction}
              submitLabel={t('panel:guilds.blacklist')}
              tone="danger"
              confirm={t('panel:guilds.blacklist_are_you_sure')}
            >
              <Field label={t('panel:guilds.guild_id')}>
                <input
                  name="guildId"
                  required
                  pattern="\d{5,22}"
                  inputMode="numeric"
                  className={inputClass}
                />
              </Field>
              <Field label={t('panel:common.reason')}>
                <input name="reason" required minLength={3} maxLength={500} className={inputClass} />
              </Field>
            </ActionForm>
          </Card>
          <Card title={t('panel:guilds.blacklisted_title', { count: blacklist.length })}>
            <ul className="space-y-3 text-sm">
              {blacklist.map((row) => (
                <li key={row.guildId} className="rounded-lg border border-line bg-panel-2 p-3">
                  <div className="font-mono text-xs">{row.guildId}</div>
                  <div className="mt-1">{row.reason}</div>
                  <div className="mt-1 text-xs text-muted">
                    {row.moderatorId ? (names[row.moderatorId] ?? row.moderatorId) : '—'} ·{' '}
                    {f.date(row.createdAt)}
                  </div>
                  <ActionForm
                    action={unblacklistAction}
                    submitLabel={t('panel:guilds.unblacklist')}
                    tone="neutral"
                    className="mt-2"
                  >
                    <input type="hidden" name="guildId" value={row.guildId} />
                  </ActionForm>
                </li>
              ))}
              {!blacklist.length ? <li className="text-muted">{t('panel:common.no_data')}</li> : null}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
