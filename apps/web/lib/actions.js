import { brand } from '@mintora/config';
import { audit, createLogger, money, ValidationError } from '@mintora/core';
import { revalidatePath } from 'next/cache';
import { getT } from './i18n.js';
import { can, currentStaff } from './session.js';

const log = createLogger('panel');

/** Localized message for a domain error (same key mapping as the bot). */
export function errorMessage(error, t) {
  if (error?.key && error?.expected) {
    const key = error.key.includes(':') ? error.key : error.key.replace(/^(\w+)\./, '$1:');
    const vars = Object.fromEntries(
      Object.entries(error.vars ?? {}).map(([name, value]) => [
        name,
        typeof value === 'bigint' ? value.toString() : value,
      ]),
    );
    return t(key, { bot: brand().botName, ...vars });
  }
  return t('panel:errors.unexpected');
}

/** FormData → plain object (repeated names become arrays, checkboxes "on" → true). */
export function formFields(formData) {
  const fields = {};
  if (!formData?.entries) return fields;
  for (const [name, value] of formData.entries()) {
    if (name.startsWith('$ACTION')) continue;
    const parsed = value === 'on' ? true : value;
    if (name in fields) fields[name] = [].concat(fields[name], parsed);
    else fields[name] = parsed;
  }
  return fields;
}

/** Validates with a zod schema; invalid input becomes a friendly ValidationError. */
export function parse(schema, fields) {
  const result = schema.safeParse(fields);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ValidationError('panel.errors.invalid_field', { field: issue?.path?.join('.') || '?' });
  }
  return result.data;
}

/** "2.5k", "1,000,000", "-500" → BigInt (sign allowed when `signed`). */
export function amountOf(value, { signed = false } = {}) {
  const raw = String(value ?? '').trim();
  const negative = signed && raw.startsWith('-');
  const parsed = money.parseAmount(negative ? raw.slice(1) : raw);
  if (!parsed) throw new ValidationError('errors.invalid_amount');
  return negative ? -parsed : parsed;
}

/**
 * Runs a server action body with RBAC, error mapping, error logging and
 * revalidation. The handler returns the success message (or nothing).
 * @param {string|null} permission
 * @param {FormData} formData
 * @param {(ctx: { member: any, form: Record<string, any>, t: Function }) => Promise<string|void>} handler
 * @param {{ revalidate?: string | string[] }} [options]
 */
export async function runAction(permission, formData, handler, { revalidate } = {}) {
  const { t } = await getT();
  const member = await currentStaff();
  if (!member) return { ok: false, message: t('panel:errors.signed_out') };
  if (permission && !can(member, permission)) return { ok: false, message: t('panel:errors.forbidden') };
  try {
    const message = await handler({ member, form: formFields(formData), t });
    // Panel pages are dynamic: refreshing the layout re-renders the current page with fresh data.
    revalidatePath('/panel', 'layout');
    for (const path of [].concat(revalidate ?? [])) revalidatePath(path);
    return { ok: true, message: message || t('panel:common.saved') };
  } catch (error) {
    if (!error?.expected) {
      log.error({ err: error, actor: member.userId }, 'panel action failed');
      await audit.logError(null, { source: 'panel', error, context: { actor: member.userId, permission } });
    }
    return { ok: false, message: errorMessage(error, t) };
  }
}
