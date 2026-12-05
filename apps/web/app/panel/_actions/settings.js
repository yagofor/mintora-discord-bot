'use server';

import { audit, settings, ValidationError } from '@mintora/core';
import { runAction } from '@/lib/actions.js';
import { applyField, coerceField, getPath, SETTINGS_GROUPS } from '@/lib/settings-schema.js';

/** Saves the editable fields of one settings group (bound with the group key). */
export async function saveSettingsGroup(group, _prev, formData) {
  const spec = SETTINGS_GROUPS[group];
  if (!spec) return { ok: false, message: 'unknown settings group' };
  return runAction(spec.permission, formData, async ({ member, form, t }) => {
    const current = settings.setting(group);
    const patch = {};
    const before = {};
    for (const field of spec.fields) {
      const value = coerceField(
        field,
        field.type === 'bool' ? (form[field.path] ?? false) : form[field.path],
      );
      if (value === null)
        throw new ValidationError('panel.errors.invalid_field', {
          field: t(`panel:fields.${group}.${field.path}`),
        });
      if (value !== getPath(current, field.path)) {
        applyField(patch, current, field.path, value);
        applyField(before, current, field.path, getPath(current, field.path) ?? null);
      }
    }
    if (!Object.keys(patch).length) return t('panel:common.no_changes');
    await settings.updateSetting(group, patch, { actorId: member.userId });
    await audit.audit(null, {
      actorId: member.userId,
      action: 'settings.update',
      targetType: 'setting',
      targetId: group,
      before,
      after: patch,
      source: 'panel',
    });
    return t('panel:common.saved');
  });
}
