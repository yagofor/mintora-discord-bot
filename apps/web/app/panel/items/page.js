import { admin, items } from '@mintora/core';
import { ActionForm } from '@/components/action-form.js';
import { Badge, Card, inputClass, PageHeader, Table } from '@/components/ui.js';
import { webFormatter } from '@/lib/format.js';
import { getT } from '@/lib/i18n.js';
import { requireStaff } from '@/lib/session.js';
import { resetItemAction, updateItemAction } from './actions.js';

export const dynamic = 'force-dynamic';

const RARITY_TONES = {
  common: 'neutral',
  uncommon: 'brand',
  rare: 'info',
  epic: 'warning',
  legendary: 'danger',
};

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:nav.items') };
}

export default async function ItemsPage({ searchParams }) {
  await requireStaff('items.manage');
  const params = await searchParams;
  const { t, locale } = await getT();
  const f = webFormatter(locale);
  const categories = await admin.itemCategories();
  const category = categories.includes(params.category) ? params.category : undefined;
  const query =
    String(params.q ?? '')
      .trim()
      .slice(0, 64) || undefined;
  const list = await admin.listItemsAdmin({ category, query });

  return (
    <>
      <PageHeader
        title={t('panel:items.title')}
        subtitle={t('panel:items.subtitle', { count: list.length })}
      />
      <Card>
        <form method="get" className="mb-4 flex flex-wrap gap-3">
          <input
            name="q"
            defaultValue={query ?? ''}
            placeholder={t('panel:items.search')}
            className={`${inputClass} max-w-xs`}
          />
          <select
            name="category"
            defaultValue={category ?? ''}
            className={`${inputClass} w-48`}
            aria-label={t('panel:items.category')}
          >
            <option value="">{t('panel:items.all_categories')}</option>
            {categories.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-black hover:bg-brand-2"
          >
            {t('panel:common.filter')}
          </button>
        </form>
        <Table
          rowKey={(row) => row.key}
          columns={[
            {
              key: 'item',
              label: t('panel:users.item'),
              render: (row) => (
                <span>
                  {row.emoji} {items.itemName(row, t)}
                  <span className="block font-mono text-xs text-muted">{row.key}</span>
                </span>
              ),
            },
            { key: 'category', label: t('panel:items.category'), render: (row) => row.category },
            {
              key: 'rarity',
              label: t('panel:items.rarity'),
              render: (row) => (
                <Badge tone={RARITY_TONES[row.rarity]}>{t(`common:rarity.${row.rarity}`)}</Badge>
              ),
            },
            {
              key: 'basePrice',
              label: t('panel:items.base_price'),
              align: 'right',
              render: (row) => (row.basePrice === null ? '—' : f.money(row.basePrice)),
            },
            {
              key: 'sellValue',
              label: t('panel:items.sell_value'),
              align: 'right',
              render: (row) => (row.sellValue === null ? '—' : f.money(row.sellValue)),
            },
            {
              key: 'supply',
              label: t('panel:items.supply'),
              align: 'right',
              render: (row) => (row.maxSupply ? `${f.num(row.issued)} / ${f.num(row.maxSupply)}` : '∞'),
            },
            {
              key: 'flags',
              label: t('panel:common.status'),
              render: (row) => (
                <div className="flex flex-wrap gap-1">
                  {row.enabled ? null : <Badge tone="danger">{t('panel:items.disabled')}</Badge>}
                  {row.inShop ? <Badge tone="brand">{t('panel:items.in_shop')}</Badge> : null}
                  {row.customized ? <Badge tone="info">{t('panel:items.customized')}</Badge> : null}
                  {row.levelReq > 1 ? <Badge>L{row.levelReq}</Badge> : null}
                </div>
              ),
            },
            {
              key: 'edit',
              label: '',
              render: (row) => (
                <details className="text-sm">
                  <summary className="cursor-pointer text-xs text-muted hover:text-brand">
                    {t('panel:common.edit')}
                  </summary>
                  <div className="mt-2 w-72 space-y-3 rounded-lg border border-line bg-panel-2 p-3">
                    <ActionForm action={updateItemAction} submitLabel={t('panel:common.save')}>
                      <input type="hidden" name="key" value={row.key} />
                      <div className="grid grid-cols-2 gap-2">
                        <label className="text-xs text-muted">
                          {t('panel:items.base_price')}
                          <input
                            name="basePrice"
                            defaultValue={row.basePrice?.toString() ?? ''}
                            inputMode="numeric"
                            className={inputClass}
                          />
                        </label>
                        <label className="text-xs text-muted">
                          {t('panel:items.sell_value')}
                          <input
                            name="sellValue"
                            defaultValue={row.sellValue?.toString() ?? ''}
                            inputMode="numeric"
                            className={inputClass}
                          />
                        </label>
                        <label className="text-xs text-muted">
                          {t('panel:items.level_req')}
                          <input
                            name="levelReq"
                            type="number"
                            min={1}
                            max={500}
                            defaultValue={row.levelReq}
                            className={inputClass}
                          />
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-3 text-xs">
                        <label className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            name="enabled"
                            defaultChecked={row.enabled}
                            className="accent-brand"
                          />{' '}
                          {t('panel:items.enabled')}
                        </label>
                        <label className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            name="inShop"
                            defaultChecked={row.inShop}
                            className="accent-brand"
                          />{' '}
                          {t('panel:items.in_shop')}
                        </label>
                        <label className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            name="tradeable"
                            defaultChecked={row.tradeable}
                            className="accent-brand"
                          />{' '}
                          {t('panel:items.tradeable')}
                        </label>
                      </div>
                    </ActionForm>
                    {row.customized ? (
                      <ActionForm
                        action={resetItemAction}
                        submitLabel={t('panel:items.reset')}
                        tone="neutral"
                        confirm={t('panel:items.reset_are_you_sure')}
                      >
                        <input type="hidden" name="key" value={row.key} />
                      </ActionForm>
                    ) : null}
                  </div>
                </details>
              ),
            },
          ]}
          rows={list}
          empty={t('panel:common.no_data')}
        />
        <p className="mt-4 text-xs text-muted">{t('panel:items.prices_hint')}</p>
      </Card>
    </>
  );
}
