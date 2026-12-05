'use server';

import { monetary, ValidationError } from '@mintora/core';
import { amountOf, runAction } from '@/lib/actions.js';
import { webFormatter } from '@/lib/format.js';

const reasonOf = (value) => {
  const reason = String(value ?? '').trim();
  if (reason.length < 3 || reason.length > 300) throw new ValidationError('errors.reason_required');
  return reason;
};

export async function mintAction(_prev, formData) {
  return runAction('economy.mint', formData, async ({ member, form, t }) => {
    const amount = amountOf(form.amount);
    const { event } = await monetary.mint({
      amount,
      reason: reasonOf(form.reason),
      actorId: member.userId,
      source: 'panel',
    });
    return t('panel:economy.minted', { amount: webFormatter(t.locale).money(amount), id: event.id });
  });
}

export async function burnAction(_prev, formData) {
  return runAction('economy.mint', formData, async ({ member, form, t }) => {
    const amount = amountOf(form.amount);
    const { event } = await monetary.burn({
      amount,
      reason: reasonOf(form.reason),
      actorId: member.userId,
      source: 'panel',
    });
    return t('panel:economy.burned', { amount: webFormatter(t.locale).money(amount), id: event.id });
  });
}

export async function decideProposalAction(_prev, formData) {
  return runAction('economy.mint', formData, async ({ member, form, t }) => {
    const approve = form.decision === 'approve';
    const { applied } = await monetary.decideProposal({
      id: Number(form.id),
      approve,
      actorId: member.userId,
      source: 'panel',
    });
    return applied ? t('panel:economy.proposal_applied') : t('panel:economy.proposal_rejected');
  });
}
