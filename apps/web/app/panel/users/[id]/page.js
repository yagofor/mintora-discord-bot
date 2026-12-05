import { admin, items, ledger, users } from '@mintora/core';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '@/components/action-form.js';
import { Avatar } from '@/components/avatar.js';
import { Badge, Card, Empty, Field, inputClass, KeyValue, PageHeader, Table, Tabs } from '@/components/ui.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { can, requireStaff } from '@/lib/session.js';
import {
  adjustBalanceAction,
  banAction,
  freezeAction,
  itemAction,
  resetCooldownsAction,
  resolveFlagAction,
  unbanAction,
} from './actions.js';

export const dynamic = 'force-dynamic';

const TABS = ['overview', 'finance', 'inventory', 'assets', 'progression', 'activity', 'moderation'];

export async function generateMetadata({ params }) {
  const { id } = await params;
  return { title: id };
}

const side = (t, entry) => {
  if (!entry) return t('panel:transactions.minted');
  if (entry.type === 'system') return t(`panel:economy.accounts.${entry.owner}`);
  return `${entry.owner} · ${t(`panel:users.accounts.${entry.kind}`)}`;
};

export default async function UserPage({ params, searchParams }) {
  const member = await requireStaff('users.view');
  const { id } = await params;
  const query = await searchParams;
  if (!/^\d{5,22}$/.test(id)) notFound();
  const detail = await admin.userDetail(id);
  if (!detail) notFound();
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const tab = TABS.includes(query.tab) ? query.tab : 'overview';
  const { user } = detail;
  const canEdit = can(member, 'users.edit');
  const canBan = can(member, 'users.ban');
  const now = new Date();
  const name = user.displayName || user.username || user.id;
  const transactions = tab === 'finance' ? await ledger.userTransactions(null, id, { limit: 30 }) : [];
  const itemOptions =
    canEdit && tab === 'overview'
      ? items.allItems().map((item) => ({ key: item.key, label: items.itemName(item, t) }))
      : [];

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <Avatar id={user.id} hash={user.avatar} size={40} />
            <span>
              {name}
              <span className="ml-3 font-mono text-sm font-normal text-muted">{user.id}</span>
            </span>
          </span>
        }
        subtitle={t('panel:users.detail_subtitle', {
          joined: f.date(user.createdAt),
          active: f.ago(user.lastActiveAt),
          discord: f.date(user.discordCreatedAt),
        })}
        actions={
          <div className="flex flex-wrap gap-2">
            {detail.ban ? <Badge tone="danger">{t('panel:users.banned')}</Badge> : null}
            {user.frozen ? <Badge tone="warning">{t('panel:users.frozen')}</Badge> : null}
            {users.isJailed(user, now) ? <Badge tone="warning">{t('panel:users.jailed')}</Badge> : null}
            {users.isBankrupt(user, now) ? <Badge tone="warning">{t('panel:users.bankrupt')}</Badge> : null}
            {detail.staff ? <Badge tone="info">{t(`panel:roles.${detail.staff.role}`)}</Badge> : null}
            {user.passive ? <Badge>{t('panel:users.passive')}</Badge> : null}
          </div>
        }
      />
      <Tabs
        items={TABS.map((key) => ({
          href: `/panel/users/${id}?tab=${key}`,
          label: t(`panel:users.tabs.${key}`),
          active: key === tab,
        }))}
      />

      {tab === 'overview' ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Card title={t('panel:users.summary')} className="xl:col-span-2">
            <KeyValue
              items={[
                [t('panel:users.accounts.wallet'), f.money(detail.balances.wallet)],
                [t('panel:users.accounts.bank'), f.money(detail.balances.bank)],
                [t('panel:users.net_worth'), f.money(user.netWorth)],
                [t('panel:users.weekly_earned'), f.money(user.weeklyEarned)],
                [
                  t('panel:users.level'),
                  `${user.prestige ? `⭐${user.prestige} · ` : ''}${user.level} (${f.num(user.xp)} XP)`,
                ],
                [t('panel:users.total_xp'), f.num(user.totalXp)],
                [t('panel:users.energy'), `${users.energyOf(user, now).energy} / ${user.energyMax}`],
                [t('panel:users.job'), user.jobKey ? t(`work:jobs.${user.jobKey}.name`) : '—'],
                [
                  t('panel:users.streak'),
                  `${user.dailyStreak} (${t('panel:users.best', { value: user.bestStreak })})`,
                ],
                [t('panel:users.credit_score'), user.creditScore],
                [t('panel:users.reputation'), user.reputation],
                [t('panel:users.locale'), user.locale || user.detectedLocale || '—'],
                [
                  t('panel:users.referral'),
                  `${user.referralCode ?? '—'}${user.referredBy ? ` ← ${user.referredBy}` : ''}`,
                ],
                [t('panel:users.servers'), detail.guilds.length],
              ]}
            />
            {detail.cooldowns.length ? (
              <div className="mt-4">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
                  {t('panel:users.cooldowns')}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {detail.cooldowns.map((row) => (
                    <Badge key={row.key}>
                      {row.key} · {f.ago(row.expiresAt)}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </Card>

          <div className="space-y-4">
            {canBan ? (
              <Card title={detail.ban ? t('panel:users.unban') : t('panel:users.ban')}>
                {detail.ban ? (
                  <>
                    <p className="mb-3 text-sm">
                      <span className="text-muted">{t('panel:users.ban_reason')}:</span> {detail.ban.reason}
                      <br />
                      <span className="text-muted">{t('panel:users.ban_expires')}:</span>{' '}
                      {detail.ban.expiresAt ? f.date(detail.ban.expiresAt) : t('panel:users.permanent')}
                    </p>
                    <ActionForm action={unbanAction} submitLabel={t('panel:users.unban')} tone="neutral">
                      <input type="hidden" name="userId" value={user.id} />
                      <Field label={t('panel:common.reason')}>
                        <input name="reason" maxLength={500} className={inputClass} />
                      </Field>
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name="notify" defaultChecked className="accent-brand" />{' '}
                        {t('panel:users.notify_dm')}
                      </label>
                    </ActionForm>
                  </>
                ) : (
                  <ActionForm
                    action={banAction}
                    submitLabel={t('panel:users.ban')}
                    tone="danger"
                    confirm={t('panel:users.ban_are_you_sure', { name })}
                  >
                    <input type="hidden" name="userId" value={user.id} />
                    <Field label={t('panel:users.ban_reason')}>
                      <textarea
                        name="reason"
                        required
                        minLength={3}
                        maxLength={1000}
                        rows={2}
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
                )}
              </Card>
            ) : null}

            {canEdit ? (
              <>
                <Card title={t('panel:users.adjust_balance')} subtitle={t('panel:users.adjust_hint')}>
                  <ActionForm
                    action={adjustBalanceAction}
                    submitLabel={t('panel:common.apply')}
                    confirm={t('panel:users.adjust_are_you_sure')}
                  >
                    <input type="hidden" name="userId" value={user.id} />
                    <div className="grid grid-cols-2 gap-3">
                      <Field label={t('panel:economy.amount')}>
                        <input name="amount" required placeholder="5000 / -2k" className={inputClass} />
                      </Field>
                      <Field label={t('panel:users.account')}>
                        <select name="account" className={inputClass} defaultValue="wallet">
                          <option value="wallet">{t('panel:users.accounts.wallet')}</option>
                          <option value="bank">{t('panel:users.accounts.bank')}</option>
                        </select>
                      </Field>
                    </div>
                    <Field label={t('panel:common.reason')}>
                      <input name="reason" required minLength={3} maxLength={500} className={inputClass} />
                    </Field>
                  </ActionForm>
                </Card>

                <Card title={t('panel:users.items')}>
                  <ActionForm action={itemAction} submitLabel={t('panel:common.apply')}>
                    <input type="hidden" name="userId" value={user.id} />
                    <div className="grid grid-cols-3 gap-3">
                      <Field label={t('panel:users.item')}>
                        <input name="itemKey" list="item-keys" required className={inputClass} />
                      </Field>
                      <Field label={t('panel:users.quantity')}>
                        <input
                          name="quantity"
                          type="number"
                          min={1}
                          max={10000}
                          defaultValue={1}
                          className={inputClass}
                        />
                      </Field>
                      <Field label={t('panel:users.mode')}>
                        <select name="mode" className={inputClass} defaultValue="grant">
                          <option value="grant">{t('panel:users.grant')}</option>
                          <option value="revoke">{t('panel:users.revoke')}</option>
                        </select>
                      </Field>
                    </div>
                    <datalist id="item-keys">
                      {itemOptions.map((option) => (
                        <option key={option.key} value={option.key}>
                          {option.label}
                        </option>
                      ))}
                    </datalist>
                    <Field label={t('panel:common.reason')}>
                      <input name="reason" required minLength={3} maxLength={500} className={inputClass} />
                    </Field>
                  </ActionForm>
                </Card>

                <Card title={t('panel:users.account_controls')}>
                  <div className="space-y-4">
                    <ActionForm
                      action={resetCooldownsAction}
                      submitLabel={t('panel:users.reset_cooldowns')}
                      tone="neutral"
                    >
                      <input type="hidden" name="userId" value={user.id} />
                      <Field label={t('panel:users.cooldown_key')} hint={t('panel:users.cooldown_key_hint')}>
                        <input name="key" maxLength={64} placeholder="daily" className={inputClass} />
                      </Field>
                    </ActionForm>
                    <ActionForm
                      action={freezeAction}
                      submitLabel={user.frozen ? t('panel:users.unfreeze') : t('panel:users.freeze')}
                      tone={user.frozen ? 'neutral' : 'danger'}
                      confirm={user.frozen ? undefined : t('panel:users.freeze_are_you_sure')}
                    >
                      <input type="hidden" name="userId" value={user.id} />
                      <input type="hidden" name="frozen" value={user.frozen ? 'false' : 'true'} />
                      <Field label={t('panel:common.reason')}>
                        <input name="reason" maxLength={500} className={inputClass} />
                      </Field>
                    </ActionForm>
                  </div>
                </Card>
              </>
            ) : null}
          </div>
        </div>
      ) : null}

      {tab === 'finance' ? (
        <div className="space-y-4">
          <Card
            title={t('panel:users.transactions')}
            actions={
              <Link
                href={`/panel/transactions?user=${user.id}`}
                className="text-xs text-brand hover:underline"
              >
                {t('panel:common.see_all')}
              </Link>
            }
          >
            <Table
              columns={[
                { key: 'createdAt', label: t('panel:common.date'), render: (row) => f.date(row.createdAt) },
                {
                  key: 'type',
                  label: t('panel:common.type'),
                  render: (row) => <span className="font-mono text-xs">{row.type}</span>,
                },
                {
                  key: 'amount',
                  label: t('panel:economy.amount'),
                  align: 'right',
                  render: (row) => (
                    <span
                      className={
                        row.direction === 'in' ? 'text-brand' : row.direction === 'out' ? 'text-danger' : ''
                      }
                    >
                      {row.direction === 'in' ? '+' : row.direction === 'out' ? '−' : ''}
                      {f.money(row.amount)}
                    </span>
                  ),
                },
                { key: 'from', label: t('panel:transactions.from'), render: (row) => side(t, row.from) },
                {
                  key: 'to',
                  label: t('panel:transactions.to'),
                  render: (row) => (row.to ? side(t, row.to) : t('panel:transactions.burned')),
                },
              ]}
              rows={transactions}
              empty={t('panel:common.no_data')}
            />
          </Card>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Card title={t('panel:users.portfolio')}>
              <Table
                columns={[
                  {
                    key: 'ticker',
                    label: t('panel:market.ticker'),
                    render: (row) => `${row.emoji ?? ''} ${row.ticker}`,
                  },
                  {
                    key: 'shares',
                    label: t('panel:market.shares'),
                    align: 'right',
                    render: (row) => f.num(row.shares),
                  },
                  {
                    key: 'avgCost',
                    label: t('panel:market.avg_cost'),
                    align: 'right',
                    render: (row) => f.dec(row.avgCost),
                  },
                  {
                    key: 'value',
                    label: t('panel:market.value'),
                    align: 'right',
                    render: (row) => f.money(Math.round(row.shares * (row.price ?? 0))),
                  },
                ]}
                rows={detail.holdings}
                empty={t('panel:common.no_data')}
              />
            </Card>
            <Card title={t('panel:users.loans_deposits')}>
              <Table
                columns={[
                  {
                    key: 'kind',
                    label: t('panel:common.type'),
                    render: (row) => t(`panel:users.finance_kinds.${row.kind}`),
                  },
                  {
                    key: 'amount',
                    label: t('panel:economy.amount'),
                    align: 'right',
                    render: (row) => f.money(row.amount),
                  },
                  {
                    key: 'rate',
                    label: t('panel:users.rate'),
                    align: 'right',
                    render: (row) => (row.rate === null ? '—' : `${f.dec(row.rate)}%`),
                  },
                  {
                    key: 'status',
                    label: t('panel:common.status'),
                    render: (row) => (
                      <Badge
                        tone={
                          row.status === 'active' ? 'info' : row.status === 'defaulted' ? 'danger' : 'neutral'
                        }
                      >
                        {row.status}
                      </Badge>
                    ),
                  },
                  { key: 'due', label: t('panel:users.due'), render: (row) => f.date(row.due) },
                ]}
                rows={[
                  ...detail.loans.map((row) => ({
                    kind: 'loan',
                    amount: row.outstanding,
                    rate: row.rate,
                    status: row.status,
                    due: row.dueAt,
                    id: `l${row.id}`,
                  })),
                  ...detail.deposits.map((row) => ({
                    kind: 'deposit',
                    amount: row.principal,
                    rate: row.rate,
                    status: row.status,
                    due: row.maturesAt,
                    id: `d${row.id}`,
                  })),
                  ...detail.policies.map((row) => ({
                    kind: `policy_${row.type}`,
                    amount: row.premium,
                    rate: null,
                    status: row.status,
                    due: row.expiresAt,
                    id: `p${row.id}`,
                  })),
                ]}
                rowKey={(row) => row.id}
                empty={t('panel:common.no_data')}
              />
            </Card>
          </div>
        </div>
      ) : null}

      {tab === 'inventory' ? (
        <Card title={t('panel:users.inventory')}>
          <Table
            columns={[
              {
                key: 'item',
                label: t('panel:users.item'),
                render: (row) =>
                  `${row.emoji ?? '📦'} ${items.itemName(items.getItem(row.itemKey) ?? { key: row.itemKey }, t)}`,
              },
              { key: 'category', label: t('panel:items.category'), render: (row) => row.category ?? '—' },
              {
                key: 'rarity',
                label: t('panel:items.rarity'),
                render: (row) => (row.rarity ? t(`common:rarity.${row.rarity}`) : '—'),
              },
              {
                key: 'quantity',
                label: t('panel:users.quantity'),
                align: 'right',
                render: (row) => f.num(row.quantity),
              },
              {
                key: 'details',
                label: t('panel:users.details'),
                render: (row) =>
                  [
                    row.serial ? `#${row.serial}` : null,
                    row.durability !== null ? `🛠 ${row.durability}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || '—',
              },
              { key: 'acquiredAt', label: t('panel:users.acquired'), render: (row) => f.ago(row.acquiredAt) },
            ]}
            rows={detail.inventory}
            rowKey={(row) => row.id}
            empty={t('panel:users.empty_inventory')}
          />
        </Card>
      ) : null}

      {tab === 'assets' ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Card title={t('panel:users.properties')}>
            {detail.properties.length ? (
              <ul className="space-y-1 text-sm">
                {detail.properties.map((row) => (
                  <li key={row.id} className="flex justify-between gap-3">
                    <span>
                      {t(`assets:property.names.${row.propertyKey}`)} #{row.serial}
                    </span>
                    <span className="num text-muted">{f.money(row.purchasePrice, { short: true })}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>{t('panel:common.no_data')}</Empty>
            )}
          </Card>
          <Card title={t('panel:users.businesses')}>
            {detail.businesses.length ? (
              <ul className="space-y-1 text-sm">
                {detail.businesses.map((row) => (
                  <li key={row.id} className="flex justify-between gap-3">
                    <span>
                      {t(`assets:business.names.${row.businessKey}`)} · L{row.level}
                    </span>
                    <span className="num text-muted">{f.money(row.totalEarned, { short: true })}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>{t('panel:common.no_data')}</Empty>
            )}
          </Card>
          <Card title={t('panel:users.pets')}>
            {detail.pets.length ? (
              <ul className="space-y-1 text-sm">
                {detail.pets.map((row) => (
                  <li key={row.id} className="flex justify-between gap-3">
                    <span>
                      {row.active ? '★ ' : ''}
                      {row.name} ({t(`assets:pets.species.${row.petKey}`)}) · L{row.level}
                    </span>
                    <span className="num text-muted">
                      🍖 {row.hunger} · 💖 {row.happiness}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>{t('panel:common.no_data')}</Empty>
            )}
          </Card>
        </div>
      ) : null}

      {tab === 'progression' ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Card title={t('panel:users.quests')}>
            <Table
              columns={[
                {
                  key: 'questKey',
                  label: t('panel:users.quest'),
                  render: (row) =>
                    t(`progress:quests.names.${row.questKey.replace(/^w_/, '')}`, { target: row.target }),
                },
                { key: 'period', label: t('panel:users.period'), render: (row) => row.periodKey },
                {
                  key: 'progress',
                  label: t('panel:users.progress'),
                  align: 'right',
                  render: (row) => `${row.progress}/${row.target}${row.claimedAt ? ' ✓' : ''}`,
                },
              ]}
              rows={detail.quests}
              rowKey={(row) => row.id}
              empty={t('panel:common.no_data')}
            />
          </Card>
          <Card title={t('panel:users.achievements')}>
            <Table
              columns={[
                {
                  key: 'achievementKey',
                  label: t('panel:users.achievement'),
                  render: (row) => t(`progress:achievements.${row.achievementKey}.name`),
                },
                {
                  key: 'tier',
                  label: t('panel:users.tier'),
                  align: 'right',
                  render: (row) => `${row.tier} (${row.claimedTier})`,
                },
              ]}
              rows={detail.achievements}
              rowKey={(row) => row.achievementKey}
              empty={t('panel:common.no_data')}
            />
          </Card>
          <Card title={t('panel:users.stats')}>
            <div className="max-h-96 overflow-y-auto">
              <KeyValue items={detail.stats.map((row) => [row.stat, f.num(row.value)])} />
            </div>
          </Card>
        </div>
      ) : null}

      {tab === 'activity' ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Card title={t('panel:users.commands')} className="xl:col-span-2">
            <Table
              columns={[
                { key: 'createdAt', label: t('panel:common.date'), render: (row) => f.date(row.createdAt) },
                {
                  key: 'command',
                  label: t('panel:logs.command'),
                  render: (row) => <span className="font-mono text-xs">/{row.command}</span>,
                },
                { key: 'guildId', label: t('panel:logs.guild'), render: (row) => row.guildId ?? 'DM' },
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
              ]}
              rows={detail.commands}
              rowKey={(row) => row.id}
              empty={t('panel:common.no_data')}
            />
          </Card>
          <Card title={t('panel:users.servers')}>
            <Table
              columns={[
                { key: 'name', label: t('panel:common.name'), render: (row) => row.name ?? row.guildId },
                {
                  key: 'commands',
                  label: t('panel:dashboard.uses'),
                  align: 'right',
                  render: (row) => f.num(row.commands),
                },
                {
                  key: 'lastSeenAt',
                  label: t('panel:users.last_active'),
                  render: (row) => f.ago(row.lastSeenAt),
                },
              ]}
              rows={detail.guilds}
              rowKey={(row) => row.guildId}
              empty={t('panel:common.no_data')}
            />
          </Card>
          <Card title={t('panel:users.audit_trail')} className="xl:col-span-3">
            <Table
              columns={[
                { key: 'createdAt', label: t('panel:common.date'), render: (row) => f.date(row.createdAt) },
                {
                  key: 'action',
                  label: t('panel:logs.action'),
                  render: (row) => <span className="font-mono text-xs">{row.action}</span>,
                },
                {
                  key: 'actorId',
                  label: t('panel:common.actor'),
                  render: (row) => row.actorId ?? t('panel:common.system'),
                },
                {
                  key: 'source',
                  label: t('panel:logs.source'),
                  render: (row) => <Badge>{row.source}</Badge>,
                },
                { key: 'reason', label: t('panel:common.reason'), render: (row) => row.reason ?? '—' },
              ]}
              rows={detail.audit}
              rowKey={(row) => row.id}
              empty={t('panel:common.no_data')}
            />
          </Card>
        </div>
      ) : null}

      {tab === 'moderation' ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Card title={t('panel:users.ban_history')}>
            <Table
              columns={[
                { key: 'id', label: '#' },
                { key: 'createdAt', label: t('panel:common.date'), render: (row) => f.date(row.createdAt) },
                { key: 'reason', label: t('panel:users.ban_reason'), render: (row) => row.reason },
                {
                  key: 'expiresAt',
                  label: t('panel:users.ban_expires'),
                  render: (row) => (row.expiresAt ? f.date(row.expiresAt) : t('panel:users.permanent')),
                },
                {
                  key: 'status',
                  label: t('panel:common.status'),
                  render: (row) =>
                    row.active ? (
                      <Badge tone="danger">{t('panel:users.active')}</Badge>
                    ) : (
                      <Badge>{row.liftReason ?? t('panel:users.lifted')}</Badge>
                    ),
                },
                {
                  key: 'dm',
                  label: 'DM',
                  render: (row) => (row.dmDelivered === null ? '—' : row.dmDelivered ? '✓' : '✗'),
                },
              ]}
              rows={detail.bans}
              rowKey={(row) => row.id}
              empty={t('panel:common.no_data')}
            />
            {detail.appeals.length ? (
              <div className="mt-4 space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                  {t('panel:moderation.appeals')}
                </h3>
                {detail.appeals.map((appeal) => (
                  <div key={appeal.id} className="rounded-lg border border-line bg-panel-2 p-3 text-sm">
                    <div className="mb-1 flex justify-between text-xs text-muted">
                      <span>#{appeal.id}</span>
                      <Badge
                        tone={
                          appeal.status === 'pending'
                            ? 'warning'
                            : appeal.status === 'accepted'
                              ? 'brand'
                              : 'danger'
                        }
                      >
                        {appeal.status}
                      </Badge>
                    </div>
                    {appeal.text}
                  </div>
                ))}
              </div>
            ) : null}
          </Card>
          <Card title={t('panel:users.flags')}>
            <Table
              columns={[
                { key: 'createdAt', label: t('panel:common.date'), render: (row) => f.date(row.createdAt) },
                {
                  key: 'kind',
                  label: t('panel:common.type'),
                  render: (row) => <span className="font-mono text-xs">{row.kind}</span>,
                },
                {
                  key: 'severity',
                  label: t('panel:logs.severity'),
                  align: 'right',
                  render: (row) => '●'.repeat(row.severity),
                },
                {
                  key: 'details',
                  label: t('panel:users.details'),
                  render: (row) => <span className="font-mono text-xs">{JSON.stringify(row.details)}</span>,
                },
                {
                  key: 'status',
                  label: t('panel:common.status'),
                  render: (row) =>
                    row.status === 'open' && canBan ? (
                      <div className="flex gap-2">
                        <ActionForm action={resolveFlagAction} submitLabel={t('panel:logs.resolve')}>
                          <input type="hidden" name="flagId" value={row.id} />
                          <input type="hidden" name="status" value="resolved" />
                        </ActionForm>
                        <ActionForm
                          action={resolveFlagAction}
                          submitLabel={t('panel:logs.dismiss')}
                          tone="neutral"
                        >
                          <input type="hidden" name="flagId" value={row.id} />
                          <input type="hidden" name="status" value="dismissed" />
                        </ActionForm>
                      </div>
                    ) : (
                      <Badge>{row.status}</Badge>
                    ),
                },
              ]}
              rows={detail.flags}
              rowKey={(row) => row.id}
              empty={t('panel:common.no_data')}
            />
          </Card>
        </div>
      ) : null}
    </>
  );
}
