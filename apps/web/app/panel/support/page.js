import { getEnv } from '@mintora/config';
import { admin, setting } from '@mintora/core';
import Link from 'next/link';
import { SettingsForm } from '@/components/settings-form.js';
import { Badge, Card, KeyValue, PageHeader, Table } from '@/components/ui.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { requireStaff } from '@/lib/session.js';

export const dynamic = 'force-dynamic';

const STATUS_TONES = { open: 'warning', claimed: 'info', closed: 'neutral' };

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:nav.support') };
}

export default async function SupportPage() {
  await requireStaff('support.manage');
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const guildId = getEnv().SUPPORT_GUILD_ID;
  const layout = setting('support');
  const tickets = await admin.listTickets({ status: 'open', limit: 50 });
  const channelLink = (id) =>
    guildId && id ? (
      <a
        href={`https://discord.com/channels/${guildId}/${id}`}
        className="font-mono text-xs hover:text-brand"
        rel="noreferrer"
      >
        {id}
      </a>
    ) : (
      <span className="text-muted">—</span>
    );

  return (
    <>
      <PageHeader
        title={t('panel:support.title')}
        subtitle={
          guildId ? t('panel:support.subtitle', { guild: guildId }) : t('panel:support.not_configured')
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card
          title={t('panel:support.automation')}
          subtitle={t('panel:support.automation_hint')}
          className="xl:col-span-2"
        >
          <SettingsForm group="support" t={t} canEdit />
        </Card>
        <div className="space-y-4">
          <Card title={t('panel:support.channels')}>
            {Object.keys(layout.channels ?? {}).length ? (
              <KeyValue items={Object.entries(layout.channels).map(([key, id]) => [key, channelLink(id)])} />
            ) : (
              <p className="text-sm text-muted">{t('panel:support.run_setup')}</p>
            )}
          </Card>
          <Card title={t('panel:support.roles')}>
            {Object.keys(layout.roles ?? {}).length ? (
              <KeyValue
                items={Object.entries(layout.roles).map(([key, id]) => [
                  key,
                  <span key={key} className="font-mono text-xs">
                    {id}
                  </span>,
                ])}
              />
            ) : (
              <p className="text-sm text-muted">{t('panel:support.run_setup')}</p>
            )}
          </Card>
        </div>
      </div>
      <Card title={t('panel:support.tickets', { count: tickets.length })} className="mt-6">
        <Table
          rowKey={(row) => row.ticket.id}
          columns={[
            { key: 'id', label: '#', render: (row) => row.ticket.id },
            {
              key: 'user',
              label: t('panel:users.user'),
              render: (row) => (
                <Link href={`/panel/users/${row.ticket.userId}`} className="hover:text-brand">
                  {row.username || row.ticket.userId}
                </Link>
              ),
            },
            {
              key: 'category',
              label: t('panel:support.category'),
              render: (row) =>
                t(`support:tickets.categories.${row.ticket.category}`, { defaultValue: row.ticket.category }),
            },
            { key: 'subject', label: t('panel:support.subject'), render: (row) => row.ticket.subject ?? '—' },
            {
              key: 'status',
              label: t('panel:common.status'),
              render: (row) => (
                <Badge tone={STATUS_TONES[row.ticket.status]}>
                  {t(`support:tickets.statuses.${row.ticket.status}`)}
                </Badge>
              ),
            },
            {
              key: 'claimedBy',
              label: t('panel:support.claimed_by'),
              render: (row) => row.ticket.claimedBy ?? '—',
            },
            {
              key: 'channel',
              label: t('panel:support.thread'),
              render: (row) => channelLink(row.ticket.channelId),
            },
            {
              key: 'lastActivityAt',
              label: t('panel:support.last_activity'),
              render: (row) => f.ago(row.ticket.lastActivityAt),
            },
          ]}
          rows={tickets}
          empty={t('panel:support.no_tickets')}
        />
      </Card>
    </>
  );
}
