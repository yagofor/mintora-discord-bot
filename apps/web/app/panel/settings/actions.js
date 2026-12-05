'use server';

import { brand } from '@mintora/config';
import { AppError, audit, settings, ValidationError } from '@mintora/core';
import { supportChannel, supportRole } from '@mintora/core/support/config.js';
import { card, view } from '@mintora/discord-ui';
import { z } from 'zod';
import { parse, runAction } from '@/lib/actions.js';
import { discordApi } from '@/lib/discord.js';

export async function maintenanceAction(_prev, formData) {
  return runAction('settings.manage', formData, async ({ member, form, t }) => {
    const input = parse(z.object({ message: z.string().trim().max(500).optional() }), form);
    const enabled = form.enabled === true;
    await settings.updateSetting(
      'maintenance',
      { enabled, message: input.message ?? '' },
      { actorId: member.userId },
    );
    await audit.audit(null, {
      actorId: member.userId,
      action: 'system.maintenance',
      after: { enabled, message: input.message ?? '' },
      source: 'panel',
    });
    return t(enabled ? 'panel:settings.maintenance_enabled' : 'panel:settings.maintenance_disabled');
  });
}

export async function featuresAction(_prev, formData) {
  return runAction('settings.manage', formData, async ({ member, form, t }) => {
    const current = settings.setting('features');
    const next = Object.fromEntries(
      Object.keys(current).map((key) => [key, form[`feature_${key}`] === true]),
    );
    const changed = Object.fromEntries(Object.entries(next).filter(([key, value]) => current[key] !== value));
    if (!Object.keys(changed).length) return t('panel:common.no_changes');
    await settings.updateSetting('features', changed, { actorId: member.userId });
    await audit.audit(null, {
      actorId: member.userId,
      action: 'settings.features',
      before: Object.fromEntries(Object.keys(changed).map((key) => [key, current[key]])),
      after: changed,
      source: 'panel',
    });
    return t('panel:common.saved');
  });
}

export async function announceAction(_prev, formData) {
  return runAction('announce', formData, async ({ member, form, t }) => {
    const input = parse(
      z.object({ title: z.string().trim().min(3).max(120), body: z.string().trim().min(3).max(3000) }),
      form,
    );
    const api = discordApi();
    if (!api) throw new AppError('panel.errors.no_token');
    const channelId = supportChannel('announcements');
    if (!channelId) throw new AppError('panel.errors.support_not_setup');
    const ping = form.ping === true ? supportRole('ping_updates') : null;
    const payload = view(
      card({
        accent: 'brand',
        icon: '📣',
        title: input.title,
        body: [input.body, ...(ping ? [`<@&${ping}>`] : [])],
        footer: `${brand().botName} · ${member.username}`,
      }),
      { mentions: { roles: ping ? [ping] : [] } },
    );
    const message = await api.send(channelId, payload);
    await audit.audit(null, {
      actorId: member.userId,
      action: 'system.announce',
      after: { title: input.title, messageId: message.id },
      source: 'panel',
    });
    return t('panel:settings.announced');
  });
}

export async function rawSettingAction(_prev, formData) {
  return runAction('settings.manage', formData, async ({ member, form, t }) => {
    const input = parse(
      z.object({
        key: z.enum(Object.keys(settings.DEFAULT_SETTINGS)),
        mode: z.enum(['save', 'reset']),
        json: z.string().max(100_000).optional(),
      }),
      form,
    );
    const before = settings.storedSettings()[input.key] ?? null;
    if (input.mode === 'reset') {
      await settings.resetSetting(input.key);
      await audit.audit(null, {
        actorId: member.userId,
        action: 'settings.reset',
        targetType: 'setting',
        targetId: input.key,
        before,
        source: 'panel',
      });
      return t('panel:settings.reset_done', { key: input.key });
    }
    let value;
    try {
      value = JSON.parse(input.json ?? '');
    } catch {
      throw new ValidationError('panel.errors.invalid_json');
    }
    const expected = settings.DEFAULT_SETTINGS[input.key];
    const kind = (entry) => (Array.isArray(entry) ? 'array' : entry === null ? 'null' : typeof entry);
    if (kind(value) !== kind(expected)) throw new ValidationError('panel.errors.invalid_json');
    await settings.updateSetting(input.key, value, { actorId: member.userId, replace: true });
    await audit.audit(null, {
      actorId: member.userId,
      action: 'settings.raw',
      targetType: 'setting',
      targetId: input.key,
      before,
      after: value,
      source: 'panel',
    });
    return t('panel:common.saved');
  });
}
