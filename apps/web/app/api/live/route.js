import { admin } from '@mintora/core';
import { webFormatter } from '@/lib/format.js';
import { getLocale } from '@/lib/i18n.js';
import { currentStaff } from '@/lib/session.js';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const INTERVAL_MS = 2_500;
const MAX_LIFETIME_MS = 10 * 60_000;

/**
 * Server-Sent Events: newest commands and transactions. Polls by id, so it
 * works across processes (bot shards, worker) without extra infrastructure.
 * The browser's EventSource reconnects automatically after the lifetime cap.
 */
export async function GET(request) {
  const member = await currentStaff();
  if (!member) return new Response('unauthorized', { status: 401 });
  const canSeeLogs = member.permissions.includes('*') || member.permissions.includes('logs.view');
  const f = webFormatter(await getLocale());
  let cursor = await admin.liveCursor();
  // Start with a little history so the feed is not empty.
  cursor = { afterCommand: Math.max(0, cursor.afterCommand - 15), afterTx: Math.max(0, cursor.afterTx - 15) };
  const encoder = new TextEncoder();
  let timer;
  const stream = new ReadableStream({
    async start(controller) {
      const startedAt = Date.now();
      const push = async () => {
        if (request.signal.aborted || Date.now() - startedAt > MAX_LIFETIME_MS) {
          clearInterval(timer);
          controller.close();
          return;
        }
        try {
          const feed = await admin.liveFeed(cursor);
          const batch = [
            ...(canSeeLogs
              ? feed.commands.map((row) => ({
                  kind: 'command',
                  id: row.id,
                  at: row.createdAt,
                  label: row.command,
                  detail: `${row.userId}${row.success ? '' : ' ✖'}${row.latencyMs ? ` · ${row.latencyMs}ms` : ''}`,
                }))
              : []),
            ...feed.transactions.map((row) => ({
              kind: 'tx',
              id: row.id,
              at: row.createdAt,
              label: row.type,
              detail: `${f.money(row.amount)}${row.userId ? ` · ${row.userId}` : ''}`,
            })),
          ].sort((a, b) => new Date(b.at) - new Date(a.at));
          if (feed.commands.length) cursor.afterCommand = Math.max(...feed.commands.map((row) => row.id));
          if (feed.transactions.length) cursor.afterTx = Math.max(...feed.transactions.map((row) => row.id));
          controller.enqueue(
            encoder.encode(batch.length ? `data: ${JSON.stringify(batch)}\n\n` : ': ping\n\n'),
          );
        } catch {
          controller.enqueue(encoder.encode(': retry\n\n'));
        }
      };
      controller.enqueue(encoder.encode('retry: 5000\n\n'));
      await push();
      timer = setInterval(push, INTERVAL_MS);
    },
    cancel() {
      clearInterval(timer);
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
