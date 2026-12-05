import { admin, staff } from '@mintora/core';
import Link from 'next/link';
import { ActionForm } from '@/components/action-form.js';
import { Badge, Card, Field, inputClass, PageHeader, Table } from '@/components/ui.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { requireStaff } from '@/lib/session.js';
import { removeStaffAction, setStaffAction } from './actions.js';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:nav.staff') };
}

export default async function StaffPage() {
  const member = await requireStaff('staff.manage');
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const list = await staff.listStaff();
  const names = await admin.namesFor(list.flatMap((row) => [row.userId, row.addedBy]));
  const assignable = staff.ROLES.filter((role) => role !== 'owner' || staff.isOwner(member.userId));

  return (
    <>
      <PageHeader title={t('panel:staff.title')} subtitle={t('panel:staff.subtitle')} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title={t('panel:staff.members', { count: list.length })} className="xl:col-span-2">
          <Table
            rowKey={(row) => row.userId}
            columns={[
              {
                key: 'user',
                label: t('panel:users.user'),
                render: (row) => (
                  <Link href={`/panel/users/${row.userId}`} className="hover:text-brand">
                    {names[row.userId] ?? row.userId}
                    <span className="block font-mono text-xs text-muted">{row.userId}</span>
                  </Link>
                ),
              },
              {
                key: 'role',
                label: t('panel:staff.role'),
                render: (row) => (
                  <Badge tone={row.role === 'owner' ? 'danger' : row.role === 'admin' ? 'warning' : 'info'}>
                    {t(`panel:roles.${row.role}`)}
                  </Badge>
                ),
              },
              {
                key: 'permissions',
                label: t('panel:staff.extra_permissions'),
                render: (row) =>
                  row.permissions?.length ? (
                    <span className="font-mono text-xs">{row.permissions.join(', ')}</span>
                  ) : (
                    '—'
                  ),
              },
              { key: 'note', label: t('panel:staff.note'), render: (row) => row.note ?? '—' },
              {
                key: 'addedBy',
                label: t('panel:staff.added_by'),
                render: (row) => (row.addedBy ? (names[row.addedBy] ?? row.addedBy) : '—'),
              },
              {
                key: 'createdAt',
                label: t('panel:common.created'),
                render: (row) => (row.createdAt ? f.date(row.createdAt) : '—'),
              },
              {
                key: 'actions',
                label: '',
                render: (row) =>
                  row.note === 'OWNER_IDS' || row.userId === member.userId ? null : (
                    <ActionForm
                      action={removeStaffAction}
                      submitLabel={t('panel:staff.remove')}
                      tone="neutral"
                      confirm={t('panel:staff.remove_are_you_sure')}
                    >
                      <input type="hidden" name="userId" value={row.userId} />
                    </ActionForm>
                  ),
              },
            ]}
            rows={list}
            empty={t('panel:common.no_data')}
          />
        </Card>
        <Card title={t('panel:staff.add')} subtitle={t('panel:staff.add_hint')}>
          <ActionForm action={setStaffAction} submitLabel={t('panel:common.save')}>
            <Field label={t('panel:transactions.user_id')}>
              <input name="userId" required pattern="\d{5,22}" inputMode="numeric" className={inputClass} />
            </Field>
            <Field label={t('panel:staff.role')}>
              <select name="role" className={inputClass} defaultValue="support">
                {assignable.map((role) => (
                  <option key={role} value={role}>
                    {t(`panel:roles.${role}`)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('panel:staff.note')}>
              <input name="note" maxLength={200} className={inputClass} />
            </Field>
            <fieldset className="space-y-1">
              <legend className="text-xs font-medium uppercase tracking-wide text-muted">
                {t('panel:staff.extra_permissions')}
              </legend>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {staff.PERMISSIONS.map((permission) => (
                  <label key={permission} className="flex items-center gap-2 text-xs">
                    <input type="checkbox" name="permissions" value={permission} className="accent-brand" />
                    <span className="font-mono">{permission}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </ActionForm>
        </Card>
      </div>
      <Card title={t('panel:staff.roles_matrix')} className="mt-6">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="px-2 py-2">{t('panel:staff.permission')}</th>
                {staff.ROLES.map((role) => (
                  <th key={role} className="px-2 py-2 text-center">
                    {t(`panel:roles.${role}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {staff.PERMISSIONS.map((permission) => (
                <tr key={permission} className="border-b border-line/50">
                  <td className="px-2 py-1.5 font-mono">{permission}</td>
                  {staff.ROLES.map((role) => {
                    const granted = staff.permissionsOf({ role });
                    const has = granted.includes('*') || granted.includes(permission);
                    return (
                      <td
                        key={role}
                        className={`px-2 py-1.5 text-center ${has ? 'text-brand' : 'text-line'}`}
                      >
                        {has ? '●' : '○'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
