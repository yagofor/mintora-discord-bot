import { setting } from '@mintora/core';
import { saveSettingsGroup } from '@/app/panel/_actions/settings.js';
import { displayField, getPath, SETTINGS_GROUPS } from '@/lib/settings-schema.js';
import { ActionForm } from './action-form.js';
import { inputClass } from './ui.js';

/** Editable settings group (server component, values from the live settings cache). */
export function SettingsForm({ group, t, canEdit }) {
  const spec = SETTINGS_GROUPS[group];
  const values = setting(group);
  const fields = (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {spec.fields.map((field) => {
        const label = t(`panel:fields.${group}.${field.path}`);
        const value = displayField(field, getPath(values, field.path));
        if (field.type === 'bool')
          return (
            <label
              key={field.path}
              className="flex items-center gap-2 rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm"
            >
              <input
                type="checkbox"
                name={field.path}
                defaultChecked={value}
                disabled={!canEdit}
                className="accent-brand"
              />
              {label}
            </label>
          );
        return (
          <label key={field.path} className="block space-y-1">
            <span className="text-xs font-medium text-muted">
              {label}
              {field.type === 'rate' ? ' (%)' : ''}
            </span>
            <input
              name={field.path}
              defaultValue={value}
              inputMode="decimal"
              disabled={!canEdit}
              className={`${inputClass} num disabled:opacity-60`}
            />
          </label>
        );
      })}
    </div>
  );
  if (!canEdit) return fields;
  return (
    <ActionForm action={saveSettingsGroup.bind(null, group)} submitLabel={t('panel:common.save')}>
      {fields}
    </ActionForm>
  );
}
