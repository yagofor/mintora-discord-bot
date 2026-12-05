import { admin, audit } from '@mintora/core';
import { transactionFilters } from '@/lib/filters.js';
import { can, currentStaff } from '@/lib/session.js';

export const dynamic = 'force-dynamic';

const MAX_ROWS = 10_000;

const cell = (value) => {
  const text = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formulas and quote every cell.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};

const owner = (side) =>
  side ? `${side.type}:${side.owner}${side.type === 'user' ? `:${side.kind}` : ''}` : '';

/** CSV export of the ledger explorer with the same filters as the page. */
export async function GET(request) {
  const member = await currentStaff();
  if (!member) return new Response('unauthorized', { status: 401 });
  if (!can(member, 'logs.view') && !can(member, 'economy.view'))
    return new Response('forbidden', { status: 403 });
  const filters = transactionFilters(Object.fromEntries(request.nextUrl.searchParams));
  const list = await admin.listTransactions({ ...filters, limit: MAX_ROWS, offset: 0 });
  const header = [
    'id',
    'created_at',
    'type',
    'amount',
    'from',
    'to',
    'user_id',
    'counterparty_id',
    'guild_id',
    'actor_id',
    'reversed_by',
    'meta',
  ];
  const lines = [header.map(cell).join(',')];
  for (const row of list) {
    lines.push(
      [
        row.id,
        row.createdAt.toISOString(),
        row.type,
        row.amount.toString(),
        owner(row.from) || 'mint',
        owner(row.to) || 'burn',
        row.userId,
        row.counterpartyId,
        row.guildId,
        row.actorId,
        row.reversedById,
        JSON.stringify(row.meta ?? {}),
      ]
        .map(cell)
        .join(','),
    );
  }
  await audit.audit(null, {
    actorId: member.userId,
    action: 'ledger.export',
    after: {
      rows: list.length,
      filters: { ...filters, since: filters.since?.toISOString(), until: filters.until?.toISOString() },
    },
    source: 'panel',
  });
  const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '-');
  return new Response(`﻿${lines.join('\r\n')}\r\n`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="transactions-${stamp}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
