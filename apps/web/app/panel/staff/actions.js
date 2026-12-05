'use server';

import { AppError, staff } from '@mintora/core';
import { z } from 'zod';
import { parse, runAction } from '@/lib/actions.js';

const userId = z.string().regex(/^\d{5,22}$/);

export async function setStaffAction(_prev, formData) {
  return runAction('staff.manage', formData, async ({ member, form, t }) => {
    const input = parse(
      z.object({ userId, role: z.enum(staff.ROLES), note: z.string().trim().max(200).optional() }),
      form,
    );
    const extra = []
      .concat(form.permissions ?? [])
      .filter((permission) => staff.PERMISSIONS.includes(permission));
    await staff.setStaff({
      userId: input.userId,
      role: input.role,
      permissions: extra,
      note: input.note || null,
      actorId: member.userId,
      source: 'panel',
    });
    return t('panel:staff.saved', { role: t(`panel:roles.${input.role}`) });
  });
}

export async function removeStaffAction(_prev, formData) {
  return runAction('staff.manage', formData, async ({ member, form, t }) => {
    const input = parse(z.object({ userId }), form);
    if (input.userId === member.userId) throw new AppError('panel.errors.cannot_remove_self');
    await staff.removeStaff({ userId: input.userId, actorId: member.userId, source: 'panel' });
    return t('panel:staff.removed');
  });
}
