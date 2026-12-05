'use server';

import { admin, bans, time, users, ValidationError } from '@mintora/core';
import { z } from 'zod';
import { amountOf, parse, runAction } from '@/lib/actions.js';
import { webFormatter } from '@/lib/format.js';

const snowflake = z.string().regex(/^\d{5,22}$/);
const reason = z.string().trim().min(3).max(500);

export async function adjustBalanceAction(_prev, formData) {
  return runAction('users.edit', formData, async ({ member, form, t }) => {
    const input = parse(z.object({ userId: snowflake, account: z.enum(['wallet', 'bank']), reason }), form);
    const amount = amountOf(form.amount, { signed: true });
    await admin.adjustBalance({ ...input, amount, actorId: member.userId, source: 'panel' });
    return t('panel:users.adjusted', { amount: webFormatter(t.locale).money(amount) });
  });
}

export async function itemAction(_prev, formData) {
  return runAction('users.edit', formData, async ({ member, form, t }) => {
    const input = parse(
      z.object({
        userId: snowflake,
        itemKey: z.string().trim().min(1).max(64),
        quantity: z.coerce.number().int().min(1).max(10_000),
        mode: z.enum(['grant', 'revoke']),
        reason,
      }),
      form,
    );
    const call = input.mode === 'grant' ? admin.grantItem : admin.revokeItem;
    await call({ ...input, actorId: member.userId, source: 'panel' });
    return t(input.mode === 'grant' ? 'panel:users.item_granted' : 'panel:users.item_revoked', {
      quantity: input.quantity,
      item: input.itemKey,
    });
  });
}

export async function resetCooldownsAction(_prev, formData) {
  return runAction('users.edit', formData, async ({ member, form, t }) => {
    const input = parse(z.object({ userId: snowflake, key: z.string().trim().max(64).optional() }), form);
    const removed = await admin.resetCooldowns({
      userId: input.userId,
      key: input.key || null,
      actorId: member.userId,
    });
    return t('panel:users.cooldowns_reset', { count: removed });
  });
}

export async function freezeAction(_prev, formData) {
  return runAction('users.edit', formData, async ({ member, form, t }) => {
    const input = parse(
      z.object({
        userId: snowflake,
        frozen: z.enum(['true', 'false']),
        reason: z.string().max(500).optional(),
      }),
      form,
    );
    const frozen = input.frozen === 'true';
    await admin.setFrozen({
      userId: input.userId,
      frozen,
      reason: input.reason ?? '',
      actorId: member.userId,
    });
    return t(frozen ? 'panel:users.frozen_done' : 'panel:users.unfrozen_done');
  });
}

export async function banAction(_prev, formData) {
  return runAction('users.ban', formData, async ({ member, form, t }) => {
    const input = parse(
      z.object({
        userId: snowflake,
        reason: z.string().trim().min(3).max(1000),
        duration: z.string().trim().max(32).optional(),
        evidence: z.string().trim().max(1000).optional(),
      }),
      form,
    );
    const durationMs = input.duration ? time.parseDuration(input.duration) : null;
    if (
      input.duration &&
      durationMs === null &&
      !['perm', 'permanent', '0', 'kalıcı', 'kalici'].includes(input.duration.toLowerCase())
    )
      throw new ValidationError('panel.errors.invalid_field', { field: t('panel:users.ban_duration') });
    await users.ensureUserById(input.userId);
    const ban = await bans.banUser({
      userId: input.userId,
      reason: input.reason,
      durationMs,
      evidence: input.evidence || null,
      moderatorId: member.userId,
      source: 'panel',
      appealable: form.appealable === true,
      notifyUser: form.notify === true,
    });
    return t('panel:users.banned_done', {
      id: ban.id,
      dm:
        ban.dmDelivered === null
          ? t('panel:users.dm_skipped')
          : ban.dmDelivered
            ? t('panel:users.dm_sent')
            : t('panel:users.dm_failed'),
    });
  });
}

export async function unbanAction(_prev, formData) {
  return runAction('users.ban', formData, async ({ member, form, t }) => {
    const input = parse(z.object({ userId: snowflake, reason: z.string().trim().max(500).optional() }), form);
    await bans.unbanUser({
      userId: input.userId,
      reason: input.reason ?? '',
      moderatorId: member.userId,
      source: 'panel',
      notifyUser: form.notify === true,
    });
    return t('panel:users.unbanned_done');
  });
}

export async function resolveFlagAction(_prev, formData) {
  return runAction('users.ban', formData, async ({ member, form, t }) => {
    const input = parse(
      z.object({ flagId: z.coerce.number().int().positive(), status: z.enum(['resolved', 'dismissed']) }),
      form,
    );
    await admin.resolveFlag({ ...input, actorId: member.userId });
    return t(`panel:logs.flag_${input.status}`);
  });
}
