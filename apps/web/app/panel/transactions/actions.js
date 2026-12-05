'use server';

import { admin } from '@mintora/core';
import { z } from 'zod';
import { parse, runAction } from '@/lib/actions.js';
import { webFormatter } from '@/lib/format.js';

export async function reverseAction(_prev, formData) {
  return runAction('economy.mint', formData, async ({ member, form, t }) => {
    const input = parse(
      z.object({
        transactionId: z.coerce.number().int().positive(),
        reason: z.string().trim().min(3).max(500),
      }),
      form,
    );
    const { reversalId, amount } = await admin.reverseTransaction({
      ...input,
      actorId: member.userId,
      source: 'panel',
    });
    return t('panel:transactions.reversed', { id: reversalId, amount: webFormatter(t.locale).money(amount) });
  });
}
