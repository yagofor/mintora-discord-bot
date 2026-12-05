import { admin, bans } from '@mintora/core';
import Link from 'next/link';
import { banAction, unbanAction } from '@/app/panel/users/[id]/actions.js';
import { ActionForm } from '@/components/action-form.js';
import { Badge, Card, Field, inputClass, PageHeader, Table } from '@/components/ui.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { requireStaff } from '@/lib/session.js';
import { decideAppealAction } from './actions.js';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:nav.moderation') };
}

export default async function ModerationPage() {
  await requireStaff('users.ban');
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const active = await bans.listBans({ active: true, limit: 100 });
  const appeals = await bans.listAppeals({ status: 'pending', limit: 50 });
  const appealBans = await admin.bansByIds(appeals.map((appeal) => appeal.banId));
  const names = await admin.namesFor([
    ...active.map((ban) => ban.userId),
    ...active.map((ban) => ban.moderatorId),
    ...appeals.map((appeal) => appeal.userId),
  ]);

  return (
    <>
      <PageHeader title={t('panel:moderation.title')} subtitle={t('panel:moderation.subtitle')} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card
          title={t('panel:moderation.appeals')}
          subtitle={t('panel:moderation.appeals_hint', { count: appeals.length })}
          className="xl:col-span-2"
        >
          {appeals.length ? (
            <div className="space-y-3">
              {appeals.map((appeal) => {
                const ban = appealBans[appeal.banId];
                return (
                  <div key={appeal.id} className="rounded-lg border border-line bg-panel-2 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <Link
                        href={`/panel/users/${appeal.userId}?tab=moderation`}
                        className="font-medium hover:text-brand"
                      >
                        {names[appeal.userId] ?? appeal.userId}
                      </Link>
                      <span className="text-xs text-muted">
                        #{appeal.id} · {f.ago(appeal.createdAt)}
                      </span>
                    </div>
                    {ban ? (
                      <p className="mt-2 text-xs text-muted">
                        {t('panel:users.ban_reason')}: <span className="text-ink">{ban.reason}</span> ·{' '}
                        {ban.expiresAt ? f.date(ban.expiresAt) : t('panel:users.permanent')}
                      </p>
                    ) : null}
                    <blockquote className="mt-3 border-l-2 border-brand pl-3 text-sm whitespace-pre-wrap">
                      {appeal.text}
                    </blockquote>
                    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                      <ActionForm
                        action={decideAppealAction}
                        submitLabel={t('panel:moderation.accept')}
                        confirm={t('panel:moderation.accept_are_you_sure')}
                      >
                        <input type="hidden" name="appealId" value={appeal.id} />
                        <input type="hidden" name="decision" value="accept" />
                        <input
                          name="response"
                          maxLength={1000}
                          placeholder={t('panel:moderation.response')}
                          className={inputClass}
                        />
                      </ActionForm>
                      <ActionForm
                        action={decideAppealAction}
                        submitLabel={t('panel:moderation.reject')}
                        tone="neutral"
                      >
                        <input type="hidden" name="appealId" value={appeal.id} />
                        <input type="hidden" name="decision" value="reject" />
                        <input
                          name="response"
                          maxLength={1000}
                          placeholder={t('panel:moderation.response')}
                          className={inputClass}
                        />
                      </ActionForm>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-muted">{t('panel:moderation.no_appeals')}</p>
          )}
        </Card>
        <Card title={t('panel:moderation.ban_by_id')}>
          <ActionForm
            action={banAction}
            submitLabel={t('panel:users.ban')}
            tone="danger"
            confirm={t('panel:moderation.ban_are_you_sure')}
          >
            <Field label={t('panel:transactions.user_id')}>
              <input name="userId" required pattern="\d{5,22}" inputMode="numeric" className={inputClass} />
            </Field>
            <Field label={t('panel:users.ban_reason')}>
              <textarea
                name="reason"
                required
                minLength={3}
                maxLength={1000}
                rows={3}
                className={inputClass}
              />
            </Field>
            <Field label={t('panel:users.ban_duration')} hint={t('panel:users.ban_duration_hint')}>
              <input name="duration" placeholder="7d" maxLength={32} className={inputClass} />
            </Field>
            <Field label={t('panel:users.ban_evidence')}>
              <input name="evidence" maxLength={1000} className={inputClass} />
            </Field>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="appealable" defaultChecked className="accent-brand" />{' '}
                {t('panel:users.appealable')}
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="notify" defaultChecked className="accent-brand" />{' '}
                {t('panel:users.notify_dm')}
              </label>
            </div>
          </ActionForm>
        </Card>
      </div>

      <Card title={t('panel:moderation.active_bans', { count: active.length })} className="mt-6">
        <Table
          rowKey={(row) => row.id}
          columns={[
            { key: 'id', label: '#' },
            {
              key: 'user',
              label: t('panel:users.user'),
              render: (row) => (
                <Link href={`/panel/users/${row.userId}?tab=moderation`} className="hover:text-brand">
                  {names[row.userId] ?? row.userId}
                </Link>
              ),
            },
            {
              key: 'reason',
              label: t('panel:users.ban_reason'),
              render: (row) => <span className="block max-w-md">{row.reason}</span>,
            },
            { key: 'createdAt', label: t('panel:common.date'), render: (row) => f.date(row.createdAt) },
            {
              key: 'expiresAt',
              label: t('panel:users.ban_expires'),
              render: (row) =>
                row.expiresAt ? (
                  f.ago(row.expiresAt)
                ) : (
                  <Badge tone="danger">{t('panel:users.permanent')}</Badge>
                ),
            },
            {
              key: 'moderator',
              label: t('panel:moderation.moderator'),
              render: (row) => (row.moderatorId ? (names[row.moderatorId] ?? row.moderatorId) : '—'),
            },
            { key: 'source', label: t('panel:logs.source'), render: (row) => <Badge>{row.source}</Badge> },
            {
              key: 'dm',
              label: 'DM',
              render: (row) =>
                row.dmDelivered === null ? (
                  '—'
                ) : row.dmDelivered ? (
                  '✓'
                ) : (
                  <span className="text-warning" title={t('panel:moderation.dm_closed')}>
                    ✗
                  </span>
                ),
            },
            {
              key: 'actions',
              label: '',
              render: (row) => (
                <ActionForm action={unbanAction} submitLabel={t('panel:users.unban')} tone="neutral">
                  <input type="hidden" name="userId" value={row.userId} />
                  <input type="hidden" name="notify" value="on" />
                </ActionForm>
              ),
            },
          ]}
          rows={active}
          empty={t('panel:moderation.no_bans')}
        />
      </Card>
    </>
  );
}
