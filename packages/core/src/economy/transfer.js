import { transactions } from '@mintora/db';
import { and, eq, gt, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { AppError, ValidationError } from '../errors.js';
import { claimOperation, post, resolveAccountId, wallet } from '../ledger/index.js';
import { price } from '../monetary/index.js';
import { notify } from '../ports/notifier.js';
import { incStat } from '../progression/stats.js';
import { checkFunnel } from '../security/index.js';
import { setting } from '../settings/index.js';
import { transferTax, transferTaxRate } from '../tax/index.js';
import { accountAgeDays, ensureUserById, isBankrupt, lockUser, userLocale } from '../users/index.js';
import { nextDayStart } from '../util/time.js';

/** Nominal daily transfer limit for a user. */
export function dailyTransferLimit(user) {
  const cfg = setting('transfers');
  return price(cfg.dailyCapBase + (user.level - 1) * cfg.dailyCapPerLevel);
}

export async function sentLast24h(executor, userId) {
  const db = executor ?? getDb();
  const walletId = await resolveAccountId(db, wallet(userId));
  const [row] = await db
    .select({ total: sql`COALESCE(SUM(${transactions.amount}), 0)` })
    .from(transactions)
    .where(
      and(
        eq(transactions.type, 'pay'),
        eq(transactions.fromAccountId, walletId),
        gt(transactions.createdAt, new Date(Date.now() - 86_400_000)),
      ),
    );
  return BigInt(row?.total ?? 0);
}

export function assertCanSend(user) {
  const cfg = setting('transfers');
  if (accountAgeDays(user) < cfg.minAccountAgeDays || (user.level < cfg.minLevel && !(user.prestige > 0))) {
    throw new AppError('errors:transfer_account_age', { days: cfg.minAccountAgeDays, level: cfg.minLevel });
  }
  if (isBankrupt(user)) throw new AppError('errors:bankrupt', { until: user.bankruptUntil });
  if (user.frozen) throw new AppError('errors:frozen');
}

/** Numbers shown on the confirmation card. */
export async function previewTransfer({ sender, amount }) {
  assertCanSend(sender);
  const tax = transferTax(amount, sender);
  const limit = dailyTransferLimit(sender);
  const used = await sentLast24h(null, sender.id);
  return {
    amount,
    tax,
    total: amount + tax,
    rate: transferTaxRate(sender),
    limit,
    used,
    remaining: limit - used,
  };
}

/**
 * Sends money to another player. The sender pays amount + transfer tax; the
 * recipient receives exactly `amount`.
 */
export async function sendMoney({ senderId, recipientId, amount, note, operationId, guildId }) {
  if (String(senderId) === String(recipientId)) throw new ValidationError('errors:self_target');
  if (amount <= 0n) throw new ValidationError('errors:invalid_amount');
  await ensureUserById(recipientId);
  const result = await getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'pay', senderId);
    const sender = await lockUser(tx, senderId);
    assertCanSend(sender);
    const recipient = await lockUser(tx, recipientId);
    if (recipient.frozen) throw new AppError('errors:target_frozen');
    const limit = dailyTransferLimit(sender);
    const used = await sentLast24h(tx, sender.id);
    if (used + amount > limit) throw new AppError('errors:transfer_limit', { limit, reset: nextDayStart() });
    const tax = transferTax(amount, sender);
    const legs = [
      {
        from: wallet(sender.id),
        to: wallet(recipient.id),
        amount,
        type: 'pay',
        userId: sender.id,
        counterpartyId: recipient.id,
        meta: note ? { note: String(note).slice(0, 200) } : {},
      },
    ];
    if (tax > 0n) {
      const { taxLegs } = await import('../tax/index.js');
      legs.push(...taxLegs(wallet(sender.id), tax, 'tax_transfer', { recipient: recipient.id }));
    }
    await post(tx, legs, { userId: sender.id, guildId, operationId });
    await incStat(tx, sender.id, 'sent', Number(amount));
    if (tax > 0n) await incStat(tx, sender.id, 'taxes_paid', Number(tax));
    await incStat(tx, recipient.id, 'received', Number(amount));
    return { amount, tax, total: amount + tax, recipient, sender };
  });
  checkFunnel(null, { recipientId }).catch(() => {});
  if (result.recipient.settings?.dmTransfers !== false) {
    notify('transfer_received', {
      userId: result.recipient.id,
      locale: userLocale(result.recipient),
      senderId: result.sender.id,
      senderName: result.sender.displayName || result.sender.username,
      amount: result.amount,
      note: note ?? null,
    }).catch(() => {});
  }
  return result;
}
