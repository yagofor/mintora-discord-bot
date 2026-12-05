'use server';

import { admin, ValidationError } from '@mintora/core';
import { z } from 'zod';
import { parse, runAction } from '@/lib/actions.js';

const optionalMoney = z
  .string()
  .trim()
  .max(20)
  .transform((value) => (value === '' ? null : value))
  .refine((value) => value === null || /^\d+$/.test(value), 'invalid');

export async function updateItemAction(_prev, formData) {
  return runAction('items.manage', formData, async ({ member, form, t }) => {
    const input = parse(
      z.object({
        key: z.string().trim().min(1).max(64),
        basePrice: optionalMoney,
        sellValue: optionalMoney,
        levelReq: z.coerce.number().int().min(1).max(500),
      }),
      form,
    );
    const patch = {
      basePrice: input.basePrice,
      sellValue: input.sellValue,
      levelReq: input.levelReq,
      inShop: form.inShop === true,
      enabled: form.enabled === true,
      tradeable: form.tradeable === true,
    };
    if (patch.inShop && patch.basePrice === null) throw new ValidationError('panel.errors.shop_needs_price');
    await admin.updateItem({ key: input.key, patch, actorId: member.userId });
    return t('panel:items.updated', { key: input.key });
  });
}

export async function resetItemAction(_prev, formData) {
  return runAction('items.manage', formData, async ({ member, form, t }) => {
    const input = parse(z.object({ key: z.string().trim().min(1).max(64) }), form);
    await admin.resetItem({ key: input.key, actorId: member.userId });
    return t('panel:items.reset_done');
  });
}
