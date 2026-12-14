import { admin } from '@mintora/core';
import Link from 'next/link';
import { resolveFlagAction } from '@/app/panel/users/[id]/actions.js';
import { ActionForm } from '@/components/action-form.js';
import { Pager } from '@/components/pager.js';
import { Badge, Card, Grid, inputClass, PageHeader, Stat, Table, Tabs } from '@/components/ui.js';
import { pageOf, withParams } from '@/lib/filters.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { can, requireStaff } from '@/lib/session.js';

export const dynamic = 'force-dynamic';

const TABS = ['commands', 'audit', 'votes', 'errors', 'security'];
const VOTE_STATUSES = ['credited', 'duplicate', 'unknown_user', 'test'];
const VOTE_TONES = { credited: 'brand', duplicate: 'neutral', unknown_user: 'warning', test: 'info' };
const PAGE_SIZE = 50;
const SNOWFLAKE = /^\d{5,22}$/;

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:nav.logs') };
}

const json = (value) => (value === null || value === undefined ? '—' : JSON.stringify(value));

export default async function LogsPage({ searchParams }) {
  const member = await requireStaff('logs.view');
  const params = await searchParams;
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const tab = TABS.includes(params.tab) ? params.tab : 'commands';
  const page = pageOf(params.page);
  const offset = (page - 1) * PAGE_SIZE;
  const user = SNOWFLAKE.test(params.user ?? '') ? params.user : undefined;
  const text = String(params.q ?? '').slice(0, 64) || undefined;
  let rows = [];
  if (tab === 'commands')
    rows = await admin.listCommandLogs({
      userId: user,
      command: text,
      failed: params.failed === '1',
      limit: PAGE_SIZE + 1,
      offset,
    });
  if (tab === 'audit')
    rows = await admin.listAuditLogs({
      actorId: user,
      action: text,
      targetId: SNOWFLAKE.test(params.target ?? '') ? params.target : undefined,
      limit: PAGE_SIZE + 1,
      offset,
    });
  const voteStatus = VOTE_STATUSES.includes(params.vstatus) ? params.vstatus : undefined;
  let voteStats = null;
  let voterNames = {};
  if (tab === 'votes') {
    rows = await admin.listVoteLogs({ userId: user, status: voteStatus, limit: PAGE_SIZE + 1, offset });
    voteStats = await admin.voteSummary();
    voterNames = await admin.namesFor(rows.map((row) => row.actorId));
  }
  if (tab === 'errors') rows = await admin.listErrorLogs({ source: text, limit: PAGE_SIZE + 1, offset });
  if (tab === 'security')
    rows = await admin.listSecurityFlags({
      status: ['open', 'resolved', 'dismissed', 'all'].includes(params.status) ? params.status : 'open',
      limit: PAGE_SIZE + 1,
      offset,
    });
  const hasMore = rows.length > PAGE_SIZE;
  rows = rows.slice(0, PAGE_SIZE);
  const canResolve = can(member, 'users.ban');
  const kept = {
    tab,
    user,
    q: text,
    failed: params.failed,
    status: params.status,
    target: params.target,
    vstatus: voteStatus,
  };

  return (
    <>
      <PageHeader title={t('panel:logs.title')} subtitle={t('panel:logs.subtitle')} />
      <Tabs
        items={TABS.map((key) => ({
          href: `/panel/logs?tab=${key}`,
          label: t(`panel:logs.tabs.${key}`),
          active: key === tab,
        }))}
      />
      {voteStats ? (
        <div className="mb-4">
          <Grid cols={4}>
            <Stat label={t('panel:logs.votes.day')} value={f.num(voteStats.day)} tone="brand" />
            <Stat label={t('panel:logs.votes.week')} value={f.num(voteStats.week)} />
            <Stat label={t('panel:logs.votes.voters')} value={f.num(voteStats.voters)} />
            <Stat
              label={t('panel:logs.votes.coins')}
              value={f.money(voteStats.coinsWeek)}
              hint={t('panel:logs.votes.total', { count: f.num(voteStats.total) })}
            />
          </Grid>
        </div>
      ) : null}
      <Card>
        <form method="get" className="mb-4 flex flex-wrap gap-3">
          <input type="hidden" name="tab" value={tab} />
          {tab !== 'errors' && tab !== 'security' ? (
            <input
              name="user"
              defaultValue={user ?? ''}
              placeholder={tab === 'audit' ? t('panel:logs.actor_id') : t('panel:transactions.user_id')}
              className={`${inputClass} max-w-xs`}
            />
          ) : null}
          {tab === 'votes' ? (
            <select
              name="vstatus"
              defaultValue={voteStatus ?? ''}
              className={`${inputClass} w-48`}
              aria-label={t('panel:common.status')}
            >
              <option value="">{t('panel:logs.votes.all')}</option>
              {VOTE_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {t(`panel:logs.votes.status.${status}`)}
                </option>
              ))}
            </select>
          ) : tab !== 'security' ? (
            <input
              name="q"
              defaultValue={text ?? ''}
              placeholder={t(`panel:logs.search.${tab}`)}
              className={`${inputClass} max-w-xs`}
            />
          ) : (
            <select
              name="status"
              defaultValue={params.status ?? 'open'}
              className={`${inputClass} w-48`}
              aria-label={t('panel:common.status')}
            >
              {['open', 'resolved', 'dismissed', 'all'].map((status) => (
                <option key={status} value={status}>
                  {t(`panel:logs.flag_status.${status}`)}
                </option>
              ))}
            </select>
          )}
          {tab === 'audit' ? (
            <input
              name="target"
              defaultValue={params.target ?? ''}
              placeholder={t('panel:logs.target_id')}
              className={`${inputClass} max-w-xs`}
            />
          ) : null}
          {tab === 'commands' ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="failed"
                value="1"
                defaultChecked={params.failed === '1'}
                className="accent-brand"
              />{' '}
              {t('panel:logs.failed_only')}
            </label>
          ) : null}
          <button
            type="submit"
            className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-black hover:bg-brand-2"
          >
            {t('panel:common.filter')}
          </button>
        </form>

        {tab === 'commands' ? (
          <Table
            rowKey={(row) => row.id}
            columns={[
              {
                key: 'createdAt',
                label: t('panel:common.date'),
                render: (row) => <span className="whitespace-nowrap">{f.date(row.createdAt)}</span>,
              },
              {
                key: 'command',
                label: t('panel:logs.command'),
                render: (row) => <span className="font-mono text-xs">/{row.command}</span>,
              },
              {
                key: 'userId',
                label: t('panel:users.user'),
                render: (row) => (
                  <Link href={`/panel/users/${row.userId}`} className="font-mono text-xs hover:text-brand">
                    {row.userId}
                  </Link>
                ),
              },
              {
                key: 'guildId',
                label: t('panel:logs.guild'),
                render: (row) => <span className="font-mono text-xs">{row.guildId ?? 'DM'}</span>,
              },
              {
                key: 'options',
                label: t('panel:logs.options'),
                render: (row) => (
                  <span
                    className="block max-w-72 truncate font-mono text-xs text-muted"
                    title={json(row.options)}
                  >
                    {json(row.options)}
                  </span>
                ),
              },
              {
                key: 'success',
                label: t('panel:common.status'),
                render: (row) =>
                  row.success ? (
                    <Badge tone="brand">OK</Badge>
                  ) : (
                    <Badge tone="danger">{row.error ?? 'error'}</Badge>
                  ),
              },
              {
                key: 'latencyMs',
                label: t('panel:dashboard.latency'),
                align: 'right',
                render: (row) => (row.latencyMs === null ? '—' : `${row.latencyMs} ms`),
              },
              { key: 'shardId', label: 'Shard', align: 'right', render: (row) => row.shardId ?? '—' },
            ]}
            rows={rows}
            empty={t('panel:common.no_data')}
          />
        ) : null}

        {tab === 'audit' ? (
          <Table
            rowKey={(row) => row.id}
            columns={[
              {
                key: 'createdAt',
                label: t('panel:common.date'),
                render: (row) => <span className="whitespace-nowrap">{f.date(row.createdAt)}</span>,
              },
              {
                key: 'action',
                label: t('panel:logs.action'),
                render: (row) => <span className="font-mono text-xs">{row.action}</span>,
              },
              {
                key: 'actorId',
                label: t('panel:common.actor'),
                render: (row) =>
                  row.actorId ? (
                    <Link
                      href={withParams('/panel/logs', { tab: 'audit', user: row.actorId })}
                      className="font-mono text-xs hover:text-brand"
                    >
                      {row.actorId}
                    </Link>
                  ) : (
                    t('panel:common.system')
                  ),
              },
              {
                key: 'target',
                label: t('panel:logs.target'),
                render: (row) =>
                  row.targetType ? (
                    <span className="font-mono text-xs">
                      {row.targetType}:{row.targetId ?? ''}
                    </span>
                  ) : (
                    '—'
                  ),
              },
              {
                key: 'change',
                label: t('panel:logs.change'),
                render: (row) => (
                  <details className="max-w-md text-xs">
                    <summary className="cursor-pointer truncate font-mono text-muted">
                      {json(row.after)}
                    </summary>
                    <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded bg-panel-2 p-2 font-mono">{`before: ${JSON.stringify(row.before, null, 2)}\nafter: ${JSON.stringify(row.after, null, 2)}`}</pre>
                  </details>
                ),
              },
              { key: 'reason', label: t('panel:common.reason'), render: (row) => row.reason ?? '—' },
              {
                key: 'source',
                label: t('panel:logs.source'),
                render: (row) => (
                  <Badge tone={row.source === 'panel' ? 'info' : 'neutral'}>{row.source}</Badge>
                ),
              },
            ]}
            rows={rows}
            empty={t('panel:common.no_data')}
          />
        ) : null}

        {tab === 'votes' ? (
          <Table
            rowKey={(row) => row.id}
            columns={[
              {
                key: 'createdAt',
                label: t('panel:common.date'),
                render: (row) => <span className="whitespace-nowrap">{f.date(row.createdAt)}</span>,
              },
              {
                key: 'user',
                label: t('panel:users.user'),
                render: (row) =>
                  row.actorId ? (
                    <Link href={`/panel/users/${row.actorId}`} className="hover:text-brand">
                      {voterNames[row.actorId] ?? row.actorId}
                    </Link>
                  ) : (
                    '—'
                  ),
              },
              {
                key: 'status',
                label: t('panel:common.status'),
                render: (row) => (
                  <Badge tone={VOTE_TONES[row.after?.status] ?? 'neutral'}>
                    {t(`panel:logs.votes.status.${row.after?.status}`, {
                      defaultValue: row.after?.status ?? '?',
                    })}
                  </Badge>
                ),
              },
              {
                key: 'coins',
                label: t('panel:logs.votes.reward'),
                align: 'right',
                render: (row) => (row.after?.coins ? f.money(BigInt(row.after.coins)) : '—'),
              },
              {
                key: 'streak',
                label: t('panel:logs.votes.streak'),
                align: 'right',
                render: (row) => (row.after?.streak ? `🔥 ${row.after.streak}` : '—'),
              },
              {
                key: 'weight',
                label: t('panel:logs.votes.weight'),
                align: 'right',
                render: (row) => `×${row.after?.weight ?? 1}`,
              },
              {
                key: 'crate',
                label: t('panel:logs.votes.crate'),
                render: (row) => <span className="font-mono text-xs">{row.after?.crate ?? '—'}</span>,
              },
              {
                key: 'voteId',
                label: 'top.gg ID',
                render: (row) => (
                  <span className="font-mono text-xs text-muted">{row.after?.voteId ?? '—'}</span>
                ),
              },
            ]}
            rows={rows}
            empty={t('panel:logs.votes.empty')}
          />
        ) : null}

        {tab === 'errors' ? (
          <Table
            rowKey={(row) => row.id}
            columns={[
              {
                key: 'createdAt',
                label: t('panel:common.date'),
                render: (row) => <span className="whitespace-nowrap">{f.date(row.createdAt)}</span>,
              },
              { key: 'source', label: t('panel:logs.source'), render: (row) => <Badge>{row.source}</Badge> },
              {
                key: 'reference',
                label: t('panel:logs.reference'),
                render: (row) => <span className="font-mono text-xs">{row.reference ?? '—'}</span>,
              },
              {
                key: 'message',
                label: t('panel:logs.message'),
                render: (row) => (
                  <details className="max-w-xl text-xs">
                    <summary className="cursor-pointer text-danger">{row.message}</summary>
                    <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded bg-panel-2 p-2 font-mono text-muted">{`${row.stack ?? ''}\n\n${JSON.stringify(row.context, null, 2)}`}</pre>
                  </details>
                ),
              },
            ]}
            rows={rows}
            empty={t('panel:logs.no_errors')}
          />
        ) : null}

        {tab === 'security' ? (
          <Table
            rowKey={(row) => row.flag.id}
            columns={[
              {
                key: 'createdAt',
                label: t('panel:common.date'),
                render: (row) => <span className="whitespace-nowrap">{f.date(row.flag.createdAt)}</span>,
              },
              {
                key: 'user',
                label: t('panel:users.user'),
                render: (row) => (
                  <Link href={`/panel/users/${row.flag.userId}?tab=moderation`} className="hover:text-brand">
                    {row.username || row.flag.userId}
                  </Link>
                ),
              },
              {
                key: 'kind',
                label: t('panel:common.type'),
                render: (row) => (
                  <span className="font-mono text-xs">
                    {t(`panel:logs.flag_kinds.${row.flag.kind}`, { defaultValue: row.flag.kind })}
                  </span>
                ),
              },
              {
                key: 'severity',
                label: t('panel:logs.severity'),
                render: (row) => (
                  <Badge
                    tone={row.flag.severity >= 3 ? 'danger' : row.flag.severity === 2 ? 'warning' : 'neutral'}
                  >
                    {'●'.repeat(row.flag.severity)}
                  </Badge>
                ),
              },
              {
                key: 'details',
                label: t('panel:users.details'),
                render: (row) => (
                  <span className="font-mono text-xs text-muted">{json(row.flag.details)}</span>
                ),
              },
              {
                key: 'status',
                label: t('panel:common.status'),
                render: (row) =>
                  row.flag.status === 'open' && canResolve ? (
                    <div className="flex gap-2">
                      <ActionForm action={resolveFlagAction} submitLabel={t('panel:logs.resolve')}>
                        <input type="hidden" name="flagId" value={row.flag.id} />
                        <input type="hidden" name="status" value="resolved" />
                      </ActionForm>
                      <ActionForm
                        action={resolveFlagAction}
                        submitLabel={t('panel:logs.dismiss')}
                        tone="neutral"
                      >
                        <input type="hidden" name="flagId" value={row.flag.id} />
                        <input type="hidden" name="status" value="dismissed" />
                      </ActionForm>
                    </div>
                  ) : (
                    <Badge>{t(`panel:logs.flag_status.${row.flag.status}`)}</Badge>
                  ),
              },
            ]}
            rows={rows}
            empty={t('panel:logs.no_flags')}
          />
        ) : null}
        <Pager base="/panel/logs" params={kept} page={page} hasMore={hasMore} t={t} />
      </Card>
    </>
  );
}
