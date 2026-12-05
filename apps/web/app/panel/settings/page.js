import { setting, settings } from '@mintora/core';
import { coverage, LOCALE_META } from '@mintora/i18n';
import { ActionForm } from '@/components/action-form.js';
import { SettingsForm } from '@/components/settings-form.js';
import { Badge, Card, Field, inputClass, PageHeader, Tabs } from '@/components/ui.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { can, requireAnyStaff } from '@/lib/session.js';
import { announceAction, featuresAction, maintenanceAction, rawSettingAction } from './actions.js';

export const dynamic = 'force-dynamic';

const GROUP_TABS = ['antiAbuse', 'logs'];

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:nav.settings') };
}

export default async function SettingsPage({ searchParams }) {
  const member = await requireAnyStaff(['settings.manage', 'announce']);
  const params = await searchParams;
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const canManage = can(member, 'settings.manage');
  const canAnnounce = can(member, 'announce');
  const maintenance = setting('maintenance');
  const features = setting('features');
  const keys = Object.keys(settings.DEFAULT_SETTINGS);
  const rawKey = keys.includes(params.key) ? params.key : 'features';
  const stored = settings.storedSettings();
  const report = coverage();
  const group = GROUP_TABS.includes(params.group) ? params.group : 'antiAbuse';

  return (
    <>
      <PageHeader title={t('panel:settings.title')} subtitle={t('panel:settings.subtitle')} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        {canManage ? (
          <Card
            title={t('panel:settings.maintenance')}
            actions={
              <Badge tone={maintenance.enabled ? 'warning' : 'brand'}>
                {maintenance.enabled ? t('panel:settings.on') : t('panel:settings.off')}
              </Badge>
            }
          >
            <ActionForm
              action={maintenanceAction}
              submitLabel={t('panel:common.save')}
              confirm={t('panel:settings.maintenance_are_you_sure')}
            >
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="enabled"
                  defaultChecked={maintenance.enabled}
                  className="accent-brand"
                />{' '}
                {t('panel:settings.maintenance_toggle')}
              </label>
              <Field
                label={t('panel:settings.maintenance_message')}
                hint={t('panel:settings.maintenance_hint')}
              >
                <textarea
                  name="message"
                  defaultValue={maintenance.message ?? ''}
                  maxLength={500}
                  rows={3}
                  className={inputClass}
                />
              </Field>
            </ActionForm>
          </Card>
        ) : null}

        {canManage ? (
          <Card title={t('panel:settings.features')} subtitle={t('panel:settings.features_hint')}>
            <ActionForm action={featuresAction} submitLabel={t('panel:common.save')}>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(features).map(([key, enabled]) => (
                  <label
                    key={key}
                    className="flex items-center gap-2 rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      name={`feature_${key}`}
                      defaultChecked={enabled}
                      className="accent-brand"
                    />
                    {t(`panel:settings.feature_names.${key}`, { defaultValue: key })}
                  </label>
                ))}
              </div>
            </ActionForm>
          </Card>
        ) : null}

        {canAnnounce ? (
          <Card title={t('panel:settings.announce')} subtitle={t('panel:settings.announce_hint')}>
            <ActionForm
              action={announceAction}
              submitLabel={t('panel:settings.announce_send')}
              confirm={t('panel:settings.announce_are_you_sure')}
            >
              <Field label={t('panel:settings.announce_title')}>
                <input name="title" required minLength={3} maxLength={120} className={inputClass} />
              </Field>
              <Field label={t('panel:settings.announce_body')} hint={t('panel:settings.announce_markdown')}>
                <textarea
                  name="body"
                  required
                  minLength={3}
                  maxLength={3000}
                  rows={6}
                  className={inputClass}
                />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="ping" className="accent-brand" />{' '}
                {t('panel:settings.announce_ping')}
              </label>
            </ActionForm>
          </Card>
        ) : null}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title={t('panel:settings.translations')} subtitle={t('panel:settings.translations_hint')}>
          <ul className="space-y-3 text-sm">
            {Object.entries(report).map(([code, entry]) => (
              <li key={code}>
                <div className="flex justify-between">
                  <span>
                    {LOCALE_META[code]?.flag} {LOCALE_META[code]?.native ?? code}
                  </span>
                  <span className="num text-muted">
                    {f.num(entry.present)} / {f.num(entry.total)} · {f.pct(entry.ratio)}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-panel-2">
                  <div
                    className={`h-full ${entry.ratio >= 0.999 ? 'bg-brand' : entry.ratio > 0.5 ? 'bg-warning' : 'bg-danger'}`}
                    style={{ width: `${Math.round(entry.ratio * 100)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Card>

        {canManage ? (
          <Card title={t('panel:settings.other')} className="xl:col-span-2">
            <Tabs
              items={GROUP_TABS.map((key) => ({
                href: `/panel/settings?group=${key}&key=${rawKey}`,
                label: t(`panel:fields.groups.${key}`),
                active: key === group,
              }))}
            />
            <SettingsForm group={group} t={t} canEdit />
          </Card>
        ) : null}
      </div>

      {canManage ? (
        <Card title={t('panel:settings.raw')} subtitle={t('panel:settings.raw_hint')} className="mt-6">
          <form method="get" className="mb-3 flex flex-wrap gap-2">
            <input type="hidden" name="group" value={group} />
            <select
              name="key"
              defaultValue={rawKey}
              className={`${inputClass} w-56`}
              aria-label={t('panel:settings.raw_key')}
            >
              {keys.map((key) => (
                <option key={key} value={key}>
                  {key}
                  {stored[key] !== undefined ? ' •' : ''}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm hover:border-muted"
            >
              {t('panel:common.open')}
            </button>
          </form>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <ActionForm
              key={rawKey}
              action={rawSettingAction}
              submitLabel={t('panel:common.save')}
              confirm={t('panel:settings.raw_are_you_sure', { key: rawKey })}
            >
              <input type="hidden" name="key" value={rawKey} />
              <input type="hidden" name="mode" value="save" />
              <textarea
                name="json"
                defaultValue={JSON.stringify(setting(rawKey), null, 2)}
                rows={18}
                spellCheck={false}
                className={`${inputClass} font-mono text-xs`}
              />
            </ActionForm>
            <div className="space-y-3 text-sm">
              <p className="text-muted">
                {stored[rawKey] !== undefined
                  ? t('panel:settings.raw_overridden')
                  : t('panel:settings.raw_default')}
              </p>
              <pre className="max-h-96 overflow-auto rounded-lg border border-line bg-panel-2 p-3 font-mono text-xs text-muted">
                {JSON.stringify(settings.DEFAULT_SETTINGS[rawKey], null, 2)}
              </pre>
              {stored[rawKey] !== undefined ? (
                <ActionForm
                  action={rawSettingAction}
                  submitLabel={t('panel:settings.raw_reset')}
                  tone="neutral"
                  confirm={t('panel:settings.raw_reset_are_you_sure', { key: rawKey })}
                >
                  <input type="hidden" name="key" value={rawKey} />
                  <input type="hidden" name="mode" value="reset" />
                </ActionForm>
              ) : null}
            </div>
          </div>
        </Card>
      ) : null}
    </>
  );
}
