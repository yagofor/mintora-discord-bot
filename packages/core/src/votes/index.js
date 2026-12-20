import { createHmac, timingSafeEqual } from 'node:crypto';
import { getEnv } from '@mintora/config';
import { users } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { audit } from '../audit/index.js';
import { getDb } from '../db.js';
import { affordable, trackWeekly } from '../income/index.js';
import { addItem } from '../items/index.js';
import { claimOperation, post, sys, wallet } from '../ledger/index.js';
import { reward } from '../monetary/index.js';
import { buildNotificationSettingsPatch } from '../notifications/prefs.js';
import { notify } from '../ports/notifier.js';
import { addXp } from '../progression/levels.js';
import { cancelReminder, scheduleReminder } from '../progression/reminders.js';
import { incStat, maxStat } from '../progression/stats.js';
import { addEnergy, lockUser, mergeUserJson, userLocale } from '../users/index.js';

/**
 * top.gg votes. A vote can be cast every 12 hours; each one pays a coin
 * reward from the treasury (doubled on top.gg's weekend multiplier), refills
 * some energy and grows a vote streak whose milestones drop crates.
 * Votes arrive through the panel's webhook route; metrics are posted by the
 * worker.
 */

export const VOTE_COOLDOWN_MS = 12 * 3_600_000;
/** A vote within this long of the previous one keeps the streak alive. */
export const VOTE_STREAK_WINDOW_MS = 36 * 3_600_000;
/** Minimum gap between two counted votes (top.gg retries a webhook several times). */
const DUPLICATE_GAP_MS = 11 * 3_600_000;
/** Real (CPI 100) coin reward of a single vote, before the streak bonus. */
export const VOTE_REWARD = 1_000;
export const VOTE_ENERGY = 25;
export const VOTE_XP = 30;
/** +10 % per streak step, at most +100 %. */
export const voteStreakBonus = (streak) => Math.min(1, Math.max(0, streak - 1) * 0.1);
/** Crate dropped at a streak milestone (every 14th vote a rare one, every 5th a common one). */
export const voteCrate = (streak) =>
  streak % 14 === 0 ? 'crate_rare' : streak % 5 === 0 ? 'crate_common' : null;

export const voteUrl = (clientId = getEnv().DISCORD_CLIENT_ID) => `https://top.gg/bot/${clientId}/vote`;

/** Vote status for `/vote` and the rewards hub. */
export function voteStatus(user, now = new Date()) {
  const vote = user?.flags?.vote ?? {};
  const lastAt = vote.lastAt ? new Date(vote.lastAt) : null;
  const nextAt = lastAt ? new Date(lastAt.getTime() + VOTE_COOLDOWN_MS) : null;
  const streakAlive = Boolean(lastAt && now - lastAt <= VOTE_STREAK_WINDOW_MS);
  const streak = streakAlive ? (vote.streak ?? 0) : 0;
  const next = streak + 1;
  return {
    lastAt,
    nextAt,
    canVote: !nextAt || nextAt <= now,
    streak,
    streakEndsAt: streakAlive ? new Date(lastAt.getTime() + VOTE_STREAK_WINDOW_MS) : null,
    total: vote.total ?? 0,
    next: { streak: next, coins: voteCoins(next, 1), crate: voteCrate(next) },
  };
}

export function voteCoins(streak, weight = 1) {
  const base = reward(VOTE_REWARD);
  return ((base * BigInt(Math.round((1 + voteStreakBonus(streak)) * 1000))) / 1000n) * BigInt(weight);
}

/**
 * Credits one vote. Idempotent: the same top.gg vote id (or a second vote
 * inside the cooldown) is ignored.
 * @returns {Promise<{ status: 'credited' | 'duplicate' | 'unknown_user', result?: object }>}
 */
export async function recordVote({
  userId,
  voteId,
  weight = 1,
  expiresAt = null,
  now = new Date(),
  db = getDb(),
}) {
  const id = String(userId ?? '');
  if (!/^\d{15,22}$/.test(id)) return { status: 'unknown_user' };
  const [known] = await db.select({ id: users.id }).from(users).where(eq(users.id, id));
  if (!known) return { status: 'unknown_user' };
  const outcome = await db.transaction(async (tx) => {
    if (voteId) {
      try {
        await claimOperation(tx, `topgg:${voteId}`, 'vote', id);
      } catch {
        return { status: 'duplicate' };
      }
    }
    const user = await lockUser(tx, id);
    const previous = user.flags?.vote ?? {};
    const lastAt = previous.lastAt ? new Date(previous.lastAt) : null;
    if (lastAt && now - lastAt < DUPLICATE_GAP_MS) return { status: 'duplicate' };
    const streak = lastAt && now - lastAt <= VOTE_STREAK_WINDOW_MS ? (previous.streak ?? 0) + 1 : 1;
    const multiplier = Math.min(2, Math.max(1, Number(weight) || 1));
    const coins = await affordable(tx, voteCoins(streak, multiplier), { allowZero: true });
    if (coins > 0n) {
      await post(
        tx,
        [
          {
            from: sys('treasury'),
            to: wallet(id),
            amount: coins,
            type: 'vote_reward',
            meta: { streak, weight: multiplier },
          },
        ],
        { userId: id },
      );
      await trackWeekly(tx, id, coins);
    }
    const energy = await addEnergy(tx, id, VOTE_ENERGY);
    const crate = voteCrate(streak);
    if (crate) await addItem(tx, id, crate, 1);
    const total = (previous.total ?? 0) + 1;
    const vote = {
      lastAt: now.toISOString(),
      expiresAt: (expiresAt ? new Date(expiresAt) : new Date(now.getTime() + VOTE_COOLDOWN_MS)).toISOString(),
      streak,
      total,
    };
    await tx
      .update(users)
      .set({ flags: sql`jsonb_set(${users.flags}, '{vote}', ${JSON.stringify(vote)}::jsonb)` })
      .where(eq(users.id, id));
    await incStat(tx, id, 'votes', 1);
    await maxStat(tx, id, 'best_vote_streak', streak);
    const xp = await addXp(tx, id, VOTE_XP, { source: 'vote' });
    return {
      status: 'credited',
      user,
      result: { coins, energy: energy.gained, crate, streak, total, weight: multiplier, xp: xp.gained },
    };
  });
  if (outcome.status !== 'credited') return { status: outcome.status };
  const { user, result } = outcome;
  // the thank-you DM says exactly what arrived, so the coins never appear unexplained
  await notify('vote_thanks', {
    userId: id,
    locale: userLocale(user),
    coins: result.coins,
    energy: result.energy,
    crate: result.crate,
    streak: result.streak,
    weight: result.weight,
    url: voteUrl(),
  });
  // opt-in DM when the next vote is possible (scheduleReminder checks the setting)
  await scheduleReminder(null, id, 'vote', new Date(now.getTime() + VOTE_COOLDOWN_MS), {
    url: voteUrl(),
  }).catch(() => {});
  return { status: 'credited', result };
}

/**
 * Turns the vote reminder DM on or off. Turning it on schedules the next
 * reminder right away: when the next vote opens, or in three hours when the
 * player can already vote.
 */
export async function setVoteReminders(userId, enabled, { now = new Date() } = {}) {
  const [user] = await getDb()
    .select()
    .from(users)
    .where(eq(users.id, String(userId)));
  const patch = buildNotificationSettingsPatch(user?.settings, { reminderVote: Boolean(enabled) });
  await mergeUserJson(null, String(userId), 'settings', patch);
  if (!enabled) {
    await cancelReminder(null, userId, 'vote');
    return { enabled: false, dueAt: null };
  }
  const status = voteStatus(user, now);
  const dueAt = status.canVote ? new Date(now.getTime() + 3 * 3_600_000) : status.nextAt;
  await scheduleReminder(null, userId, 'vote', dueAt, { url: voteUrl() });
  return { enabled: true, dueAt };
}

/** Audit action of every top.gg webhook delivery (shown in the panel's vote log). */
export const VOTE_AUDIT_ACTION = 'topgg.vote';

/**
 * Records one webhook delivery — credited, duplicate, unknown player or a
 * dashboard test — so staff can follow votes in the panel.
 */
export async function logVoteEvent({
  userId,
  status,
  voteId = null,
  weight = 1,
  result = null,
  db = getDb(),
}) {
  const id = /^\d{15,22}$/.test(String(userId ?? '')) ? String(userId) : null;
  await audit(db, {
    actorId: id,
    action: VOTE_AUDIT_ACTION,
    targetType: 'user',
    targetId: id,
    after: {
      status,
      voteId,
      weight,
      ...(result
        ? { coins: String(result.coins), streak: result.streak, crate: result.crate, energy: result.energy }
        : {}),
    },
    source: 'topgg',
  });
}

/* ───────────────────────────── Webhook verification ───────────────────────────── */

const SIGNATURE_MAX_AGE_S = 5 * 60;

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Verifies a top.gg webhook request.
 *  - v1 (`x-topgg-signature: t=…,v1=…`): HMAC-SHA256 of "{t}.{rawBody}" with
 *    the `whs_…` secret, at most five minutes old.
 *  - legacy v0: the `Authorization` header equals the configured secret.
 */
export function verifyWebhook({ rawBody, signature, authorization, secret, now = Date.now() }) {
  if (!secret) return false;
  if (signature) {
    const parts = Object.fromEntries(
      String(signature)
        .split(',')
        .map((part) => part.trim().split('=')),
    );
    const timestamp = Number(parts.t);
    if (!Number.isFinite(timestamp) || !parts.v1) return false;
    if (Math.abs(now / 1000 - timestamp) > SIGNATURE_MAX_AGE_S) return false;
    const expected = createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex');
    return safeEqual(expected, parts.v1);
  }
  return Boolean(authorization) && safeEqual(authorization, secret);
}

/**
 * Normalises a webhook body (v1 `vote.create` or legacy v0 `upvote`) to
 * `{ kind: 'vote' | 'test' | 'ignored', userId, voteId, weight, expiresAt }`.
 */
export function parseWebhook(body) {
  if (!body || typeof body !== 'object') return { kind: 'ignored' };
  if (body.type === 'vote.create') {
    const data = body.data ?? {};
    return {
      kind: 'vote',
      userId: data.user?.platform_id,
      voteId: data.id,
      weight: Number(data.weight) || 1,
      expiresAt: data.expires_at ?? null,
    };
  }
  if (body.type === 'webhook.test' || body.type === 'test')
    return { kind: 'test', userId: body.data?.user?.platform_id ?? body.user };
  if (body.type === 'upvote')
    return { kind: 'vote', userId: body.user, voteId: null, weight: body.isWeekend ? 2 : 1, expiresAt: null };
  return { kind: 'ignored' };
}

/* ───────────────────────────── Metrics ───────────────────────────── */

/**
 * Posts the server and shard count to top.gg (v1 API, project token).
 * @returns {Promise<{ posted: boolean, status?: number, skipped?: string }>}
 */
export async function postTopggMetrics({
  serverCount,
  shardCount,
  token = getEnv().TOPGG_TOKEN,
  fetchImpl = fetch,
}) {
  if (!token) return { posted: false, skipped: 'no-token' };
  const body = { server_count: Math.max(0, Math.round(serverCount)) };
  if (shardCount) body.shard_count = Math.max(1, Math.round(shardCount));
  const response = await fetchImpl('https://top.gg/api/v1/projects/@me/metrics', {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`top.gg metrics failed: ${response.status} ${text.slice(0, 200)}`);
  }
  return { posted: true, status: response.status, ...body };
}
