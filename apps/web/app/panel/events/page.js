import { admin, effects } from '@mintora/core';
import { EVENT_TYPES } from '@mintora/core/content/live-events.js';
import { ActionForm } from '@/components/action-form.js';
import { Badge, Card, Field, inputClass, PageHeader, Table } from '@/components/ui.js';
import { discordApi } from '@/lib/discord.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { requireStaff } from '@/lib/session.js';
import {
  endEventAction,
  endGiveawayAction,
  startEffectAction,
  startEventAction,
  startGiveawayAction,
} from './actions.js';

export const dynamic = 'force-dynamic';

const STATUS_TONES = { running: 'brand', scheduled: 'info', ended: 'neutral', cancelled: 'danger' };

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:nav.events') };
}

export default async function EventsPage() {
  await requireStaff('events.manage');
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const giveaways = await admin.listGiveaways({ limit: 25 });
  const events = await admin.listLiveEvents({ limit: 25 });
  const activeEffects = await admin.listEffects({ limit: 15 });
  const canPost = Boolean(discordApi());
  const now = Date.now();

  return (
    <>
      <PageHeader title={t('panel:events.title')} subtitle={t('panel:events.subtitle')} />
      {!canPost ? (
        <p className="mb-6 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning">
          {t('panel:events.no_token')}
        </p>
      ) : null}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title={t('panel:events.new_giveaway')}>
          <ActionForm action={startGiveawayAction} submitLabel={t('panel:events.start_giveaway')}>
            <Field label={t('panel:events.giveaway_title')}>
              <input name="title" required minLength={3} maxLength={120} className={inputClass} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('panel:events.prize')}>
                <input name="coins" required placeholder="50k" className={inputClass} />
              </Field>
              <Field label={t('panel:events.winners')}>
                <input
                  name="winners"
                  type="number"
                  min={1}
                  max={20}
                  defaultValue={1}
                  className={inputClass}
                />
              </Field>
              <Field label={t('panel:events.hours')}>
                <input
                  name="hours"
                  type="number"
                  min={0.1}
                  max={336}
                  step="0.1"
                  defaultValue={24}
                  className={inputClass}
                />
              </Field>
              <Field label={t('panel:events.min_level')}>
                <input
                  name="minLevel"
                  type="number"
                  min={1}
                  max={500}
                  defaultValue={3}
                  className={inputClass}
                />
              </Field>
              <Field label={t('panel:events.min_account_days')}>
                <input
                  name="minAccountDays"
                  type="number"
                  min={0}
                  max={3650}
                  defaultValue={7}
                  className={inputClass}
                />
              </Field>
            </div>
            <p className="text-xs text-muted">{t('panel:events.budget_hint')}</p>
          </ActionForm>
        </Card>
        <Card title={t('panel:events.new_event')}>
          <ActionForm action={startEventAction} submitLabel={t('panel:events.start_event')}>
            <Field label={t('panel:common.type')}>
              <select name="type" className={inputClass} defaultValue="trivia">
                {EVENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`events:types.${type}`)}
                  </option>
                ))}
              </select>
            </Field>
            <p className="text-xs text-muted">{t('panel:events.event_hint')}</p>
          </ActionForm>
        </Card>
        <Card title={t('panel:events.new_effect')}>
          <ActionForm
            action={startEffectAction}
            submitLabel={t('panel:events.start_effect')}
            confirm={t('panel:events.effect_are_you_sure')}
          >
            <Field label={t('panel:common.type')}>
              <select name="kind" className={inputClass} defaultValue="double_xp">
                {Object.values(effects.EFFECTS).map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`panel:events.effects.${kind}`)}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('panel:events.multiplier')}>
                <input
                  name="multiplier"
                  type="number"
                  min={1.05}
                  max={5}
                  step="0.05"
                  defaultValue={2}
                  className={inputClass}
                />
              </Field>
              <Field label={t('panel:events.hours')}>
                <input
                  name="hours"
                  type="number"
                  min={0.25}
                  max={72}
                  step="0.25"
                  defaultValue={2}
                  className={inputClass}
                />
              </Field>
            </div>
          </ActionForm>
          <h3 className="mt-5 mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
            {t('panel:events.effects_title')}
          </h3>
          <ul className="space-y-1 text-sm">
            {activeEffects.map((effect) => {
              const active =
                new Date(effect.startsAt).getTime() <= now && new Date(effect.endsAt).getTime() > now;
              return (
                <li key={effect.id} className="flex justify-between gap-3">
                  <span>
                    {t(`panel:events.effects.${effect.kind}`, { defaultValue: effect.kind })} ×
                    {f.dec(effect.multiplier)}
                  </span>
                  <span className={active ? 'text-brand' : 'text-muted'}>
                    {active ? f.ago(effect.endsAt) : t('panel:events.expired')}
                  </span>
                </li>
              );
            })}
            {!activeEffects.length ? <li className="text-muted">{t('panel:common.no_data')}</li> : null}
          </ul>
        </Card>
      </div>

      <Card title={t('panel:events.giveaways')} className="mt-6">
        <Table
          rowKey={(row) => row.id}
          columns={[
            { key: 'id', label: '#' },
            {
              key: 'title',
              label: t('panel:events.giveaway_title'),
              render: (row) => (
                <span>
                  {row.title}
                  {row.auto ? <Badge tone="info">auto</Badge> : null}
                </span>
              ),
            },
            {
              key: 'prize',
              label: t('panel:events.prize'),
              align: 'right',
              render: (row) =>
                [row.prize?.coins ? f.money(row.prize.coins) : null, row.prize?.item ?? null]
                  .filter(Boolean)
                  .join(' + '),
            },
            {
              key: 'entries',
              label: t('panel:events.entries'),
              align: 'right',
              render: (row) => f.num(row.entriesCount),
            },
            {
              key: 'winnersCount',
              label: t('panel:events.winners'),
              align: 'right',
              render: (row) => `${row.winners?.length ?? 0}/${row.winnersCount}`,
            },
            { key: 'endsAt', label: t('panel:events.ends'), render: (row) => f.ago(row.endsAt) },
            {
              key: 'status',
              label: t('panel:common.status'),
              render: (row) => <Badge tone={STATUS_TONES[row.status]}>{row.status}</Badge>,
            },
            {
              key: 'actions',
              label: '',
              render: (row) => (
                <div className="flex gap-2">
                  {row.status === 'running' ? (
                    <ActionForm
                      action={endGiveawayAction}
                      submitLabel={t('panel:events.end_now')}
                      tone="neutral"
                      confirm={t('panel:events.end_are_you_sure')}
                    >
                      <input type="hidden" name="id" value={row.id} />
                      <input type="hidden" name="mode" value="end" />
                    </ActionForm>
                  ) : null}
                  {row.status === 'ended' ? (
                    <ActionForm
                      action={endGiveawayAction}
                      submitLabel={t('panel:events.reroll')}
                      tone="neutral"
                    >
                      <input type="hidden" name="id" value={row.id} />
                      <input type="hidden" name="mode" value="reroll" />
                    </ActionForm>
                  ) : null}
                </div>
              ),
            },
          ]}
          rows={giveaways}
          empty={t('panel:common.no_data')}
        />
      </Card>

      <Card title={t('panel:events.live_events')} className="mt-6">
        <Table
          rowKey={(row) => row.id}
          columns={[
            { key: 'id', label: '#' },
            {
              key: 'type',
              label: t('panel:common.type'),
              render: (row) => (
                <span>
                  {t(`events:types.${row.type}`)}
                  {row.auto ? <Badge tone="info">auto</Badge> : null}
                </span>
              ),
            },
            {
              key: 'participants',
              label: t('panel:events.participants'),
              align: 'right',
              render: (row) => f.num(row.participants),
            },
            { key: 'startsAt', label: t('panel:events.starts'), render: (row) => f.date(row.startsAt) },
            { key: 'endsAt', label: t('panel:events.ends'), render: (row) => f.ago(row.endsAt) },
            {
              key: 'status',
              label: t('panel:common.status'),
              render: (row) => <Badge tone={STATUS_TONES[row.status]}>{row.status}</Badge>,
            },
            {
              key: 'actions',
              label: '',
              render: (row) =>
                row.status === 'running' ? (
                  <ActionForm
                    action={endEventAction}
                    submitLabel={t('panel:events.end_now')}
                    tone="neutral"
                    confirm={t('panel:events.end_are_you_sure')}
                  >
                    <input type="hidden" name="id" value={row.id} />
                  </ActionForm>
                ) : null,
            },
          ]}
          rows={events}
          empty={t('panel:common.no_data')}
        />
      </Card>
    </>
  );
}
