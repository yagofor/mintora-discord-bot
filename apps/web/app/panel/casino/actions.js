'use server';

import { audit } from '@mintora/core';
import { balanceBankroll } from '@mintora/core/casino/index.js';
import { runAction } from '@/lib/actions.js';
import { webFormatter } from '@/lib/format.js';

export async function balanceBankrollAction(_prev, formData) {
  return runAction('casino.manage', formData, async ({ member, t }) => {
    const result = await balanceBankroll();
    await audit.audit(null, {
      actorId: member.userId,
      action: 'casino.balance_bankroll',
      after: result,
      source: 'panel',
    });
    const f = webFormatter(t.locale);
    if (result.swept) return t('panel:casino.swept', { amount: f.money(result.swept) });
    if (result.toppedUp) return t('panel:casino.topped_up', { amount: f.money(result.toppedUp) });
    return t('panel:casino.balanced', { amount: f.money(result.bankroll) });
  });
}
