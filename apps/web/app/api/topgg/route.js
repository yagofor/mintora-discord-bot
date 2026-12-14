import { getEnv } from '@mintora/config';
import { createLogger, votes } from '@mintora/core';
import { ensureInit } from '@/lib/init.js';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const log = createLogger('topgg');

/**
 * top.gg vote webhook. Set `${PANEL_URL}/api/topgg` as the webhook URL on
 * top.gg and put its secret in TOPGG_WEBHOOK_SECRET. Accepts the v1 signed
 * format (x-topgg-signature) and the legacy v0 Authorization header. top.gg
 * expects a 2xx within five seconds and retries on 5xx, so duplicates are
 * expected and ignored by `recordVote`.
 */
export async function POST(request) {
  const secret = getEnv().TOPGG_WEBHOOK_SECRET;
  if (!secret) return new Response('not configured', { status: 503 });
  const rawBody = await request.text();
  const valid = votes.verifyWebhook({
    rawBody,
    signature: request.headers.get('x-topgg-signature'),
    authorization: request.headers.get('authorization'),
    secret,
  });
  if (!valid) return new Response('unauthorized', { status: 401 });
  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return new Response('bad request', { status: 400 });
  }
  const event = votes.parseWebhook(body);
  if (event.kind === 'test') {
    log.info({ user: event.userId }, 'top.gg test webhook received');
    await votes.logVoteEvent({ userId: event.userId, status: 'test' }).catch(() => {});
    return Response.json({ ok: true, test: true });
  }
  if (event.kind !== 'vote') return Response.json({ ok: true, ignored: true });
  try {
    await ensureInit();
    const result = await votes.recordVote(event);
    log.info({ user: event.userId, status: result.status, streak: result.result?.streak }, 'top.gg vote');
    await votes
      .logVoteEvent({
        userId: event.userId,
        status: result.status,
        voteId: event.voteId,
        weight: event.weight,
        result: result.result,
      })
      .catch((error) => log.warn({ err: error }, 'vote log failed'));
    return Response.json({ ok: true, status: result.status });
  } catch (error) {
    log.error({ err: error, user: event.userId }, 'top.gg vote failed');
    return new Response('error', { status: 500 });
  }
}
