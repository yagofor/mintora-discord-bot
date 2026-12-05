'use server';

import { bans } from '@mintora/core';
import { z } from 'zod';
import { parse, runAction } from '@/lib/actions.js';

export async function decideAppealAction(_prev, formData) {
  return runAction('users.ban', formData, async ({ member, form, t }) => {
    const input = parse(
      z.object({
        appealId: z.coerce.number().int().positive(),
        decision: z.enum(['accept', 'reject']),
        response: z.string().trim().max(1000).optional(),
      }),
      form,
    );
    await bans.decideAppeal({
      appealId: input.appealId,
      accept: input.decision === 'accept',
      response: input.response ?? '',
      moderatorId: member.userId,
      source: 'panel',
    });
    return t(
      input.decision === 'accept' ? 'panel:moderation.appeal_accepted' : 'panel:moderation.appeal_rejected',
    );
  });
}
