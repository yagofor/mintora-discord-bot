'use server';

import { AppError, admin, audit } from '@mintora/core';
import { startIpo } from '@mintora/core/stocks/trading.js';
import { z } from 'zod';
import { parse, runAction } from '@/lib/actions.js';

const ticker = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{2,8}$/);

export async function haltAction(_prev, formData) {
  return runAction('market.manage', formData, async ({ member, form, t }) => {
    const input = parse(z.object({ ticker, minutes: z.coerce.number().int().min(0).max(1440) }), form);
    await admin.haltCompany({ ...input, actorId: member.userId });
    return t(input.minutes ? 'panel:market.halted' : 'panel:market.resumed', {
      ticker: input.ticker,
      minutes: input.minutes,
    });
  });
}

export async function ipoAction(_prev, formData) {
  return runAction('market.manage', formData, async ({ member, form, t }) => {
    const input = parse(z.object({ ticker }), form);
    const companies = await admin.listCompaniesAdmin();
    const company = companies.find((row) => row.ticker === input.ticker);
    if (!company || company.listed || company.ipo) throw new AppError('panel.errors.ipo_not_possible');
    const result = await startIpo({ ticker: input.ticker });
    await audit.audit(null, {
      actorId: member.userId,
      action: 'stocks.ipo',
      targetType: 'company',
      targetId: input.ticker,
      after: result?.ipo ?? null,
      source: 'panel',
    });
    return t('panel:market.ipo_started', { ticker: input.ticker });
  });
}
