import { createHmac } from 'node:crypto';
import { globalEffects, reminders, seasonProgress, seasons, transactions } from '@mintora/db';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prizeScale, SEASON_PRIZE_MIN_XP } from '../src/content/season.js';
import { __setEffectsForTests, EFFECTS, effectMultiplier, startEffect } from '../src/effects/index.js';
import { auditLedger, getUserBalances } from '../src/ledger/index.js';
import { scoreGame, timeFactor } from '../src/minigames/index.js';
import { expansionRoom } from '../src/monetary/model.js';
import { INBOX_TYPES, notify, setNotifier, takeInbox } from '../src/ports/notifier.js';
import { addXp } from '../src/progression/levels.js';
import { rolloverSeason, seasonStatus } from '../src/progression/season.js';
import { getUser, mergeUserJson } from '../src/users/index.js';
import {
  logVoteEvent,
  parseWebhook,
  recordVote,
  setVoteReminders,
  verifyWebhook,
  voteCrate,
  voteStatus,
} from '../src/votes/index.js';
import { closeDb, createTestUser, dbAvailable, getDb, resetDatabase } from './helpers.js';

const effect = (kind, multiplier) => ({
  kind,
  multiplier,
  startsAt: new Date(Date.now() - 60_000),
  endsAt: new Date(Date.now() + 3_600_000),
});

describe('balance fixes (pure)', () => {
  it('global effects of one kind do not stack — the strongest wins', () => {
    __setEffectsForTests([
      effect('double_xp', 1.5),
      effect('double_xp', 1.5),
      effect('double_xp', 1.5),
      effect('double_xp', 2),
    ]);
    expect(effectMultiplier(EFFECTS.DOUBLE_XP)).toBe(2);
    expect(effectMultiplier(EFFECTS.WORK_BONUS)).toBe(1);
    __setEffectsForTests([]);
  });

  it('a fast, accurate harvest at Discord click speed reaches 100 %', () => {
    // 8 ripe tiles picked one per second (each click is a Discord round trip)
    const tiles = [...Array(8).fill('ripe'), ...Array(12).fill('unripe')];
    const state = { tiles, picked: [0, 1, 2, 3, 4, 5, 6, 7], wrong: [], startedAt: 0, endedAt: 7_000 };
    expect(scoreGame('harvest', state)).toBe(1);
    // very slow play still loses at most 30 %
    expect(scoreGame('harvest', { ...state, endedAt: 600_000 })).toBeCloseTo(0.7);
    expect(timeFactor(1_000, 1_000)).toBe(1);
    expect(timeFactor(2_500, 1_000)).toBeCloseTo(0.7);
  });

  it('a quick reel after the bite is a perfect catch', () => {
    expect(scoreGame('fishing', { phase: 'done', early: false, biteAt: 0, reelAt: 1_100 })).toBe(1);
  });

  it('burned money is not re-minted as "population growth"', () => {
    const cfg = { expansionWeeklyCap: 0.02 };
    const genesis = 10_000_000_000n;
    // no population growth: the reference equals genesis, supply was burned down
    expect(
      expansionRoom({ totalSupply: 9_999_000_000n, referenceSupply: genesis, genesisSupply: genesis }, cfg),
    ).toBe(0n);
    // the population grew by 1 %: only that growth is room, minus what was already expanded
    const ref = 10_100_000_000n;
    expect(
      expansionRoom({ totalSupply: 9_999_000_000n, referenceSupply: ref, genesisSupply: genesis }, cfg),
    ).toBe(100_000_000n);
    expect(
      expansionRoom(
        { totalSupply: 10_050_000_000n, referenceSupply: ref, genesisSupply: genesis, expanded: 60_000_000n },
        cfg,
      ),
    ).toBe(40_000_000n);
  });

  it('season prizes scale with the number of qualified players', () => {
    expect(prizeScale(3)).toBeCloseTo(0.1);
    expect(prizeScale(25)).toBeCloseTo(0.5);
    expect(prizeScale(500)).toBe(1);
  });

  it('top.gg webhooks: v1 signature and legacy authorization', () => {
    const secret = 'whs_test';
    const rawBody = JSON.stringify({ type: 'vote.create', data: { id: '1' } });
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
    expect(verifyWebhook({ rawBody, signature: `t=${t},v1=${v1}`, secret })).toBe(true);
    expect(verifyWebhook({ rawBody: `${rawBody} `, signature: `t=${t},v1=${v1}`, secret })).toBe(false);
    expect(verifyWebhook({ rawBody, signature: `t=${t - 3600},v1=${v1}`, secret })).toBe(false);
    expect(verifyWebhook({ rawBody, authorization: 'legacy', secret: 'legacy' })).toBe(true);
    expect(verifyWebhook({ rawBody, authorization: 'nope', secret: 'legacy' })).toBe(false);
    expect(verifyWebhook({ rawBody, authorization: '', secret: '' })).toBe(false);
  });

  it('top.gg webhooks: v1 and v0 payloads normalise to one shape', () => {
    expect(
      parseWebhook({
        type: 'vote.create',
        data: { id: 'v1', weight: 2, expires_at: '2026-12-15T00:00:00Z', user: { platform_id: '123' } },
      }),
    ).toMatchObject({ kind: 'vote', userId: '123', voteId: 'v1', weight: 2 });
    expect(parseWebhook({ type: 'upvote', user: '456', isWeekend: true })).toMatchObject({
      kind: 'vote',
      userId: '456',
      weight: 2,
    });
    expect(parseWebhook({ type: 'webhook.test', data: {} }).kind).toBe('test');
    expect(parseWebhook({ type: 'other' }).kind).toBe('ignored');
  });

  it('vote streak milestones drop crates', () => {
    expect(voteCrate(1)).toBeNull();
    expect(voteCrate(3)).toBeNull();
    expect(voteCrate(5)).toBe('crate_common');
    expect(voteCrate(14)).toBe('crate_rare');
  });
});

describe.skipIf(!dbAvailable())('balance fixes (database)', () => {
  beforeAll(async () => {
    await resetDatabase();
  });
  beforeEach(() => setNotifier(null));
  afterAll(async () => {
    setNotifier(null);
    await closeDb();
  });

  it('a repeated contract buff extends the running effect instead of stacking', async () => {
    const first = await startEffect({
      kind: 'double_xp',
      multiplier: 1.5,
      durationMs: 3_600_000,
      source: 'contract:1',
      extend: true,
    });
    const second = await startEffect({
      kind: 'double_xp',
      multiplier: 1.5,
      durationMs: 7_200_000,
      source: 'contract:2',
      extend: true,
    });
    expect(second.id).toBe(first.id);
    expect(second.endsAt.getTime()).toBeGreaterThan(first.endsAt.getTime());
    const rows = await getDb().select().from(globalEffects).where(eq(globalEffects.kind, 'double_xp'));
    expect(rows).toHaveLength(1);
    expect(effectMultiplier(EFFECTS.DOUBLE_XP)).toBe(1.5);
    await getDb().delete(globalEffects);
    __setEffectsForTests([]);
  });

  it('season prizes skip players below the XP threshold', async () => {
    await resetDatabase();
    const [active, idle] = [await createTestUser(), await createTestUser()];
    await seasonStatus(active.id);
    await addXp(null, active.id, SEASON_PRIZE_MIN_XP + 500, { source: 'test' });
    await addXp(null, idle.id, 3, { source: 'test' });
    await getDb()
      .update(seasons)
      .set({ endsAt: new Date(Date.now() - 1_000) })
      .where(eq(seasons.number, 1));
    const before = (await getUserBalances(null, idle.id)).wallet;
    const result = await rolloverSeason();
    expect(result.winners.map((winner) => winner.userId)).toEqual([active.id]);
    // one qualified player → 10 % of the 250,000 champion prize (scaled like every reward)
    expect(BigInt(result.winners[0].coins)).toBeLessThan(50_000n);
    expect((await getUserBalances(null, idle.id)).wallet).toBe(before);
    const progress = await getDb().select().from(seasonProgress).where(eq(seasonProgress.userId, idle.id));
    expect(progress.length).toBeGreaterThan(0);
    expect((await auditLedger()).ok).toBe(true);
  });

  it('a vote pays once, grows the streak and ignores duplicates', async () => {
    await resetDatabase();
    const user = await createTestUser();
    const now = new Date();
    const first = await recordVote({ userId: user.id, voteId: 'a', now });
    expect(first.status).toBe('credited');
    expect(first.result.coins).toBeGreaterThan(0n);
    expect(first.result.streak).toBe(1);
    // the same vote id (top.gg retry) and a second vote inside the cooldown are ignored
    expect((await recordVote({ userId: user.id, voteId: 'a', now })).status).toBe('duplicate');
    expect((await recordVote({ userId: user.id, voteId: 'b', now })).status).toBe('duplicate');
    const later = new Date(now.getTime() + 12 * 3_600_000);
    const second = await recordVote({ userId: user.id, voteId: 'c', weight: 2, now: later });
    expect(second.result.streak).toBe(2);
    expect(second.result.weight).toBe(2);
    const paid = await getDb()
      .select()
      .from(transactions)
      .where(and(eq(transactions.userId, user.id), eq(transactions.type, 'vote_reward')));
    expect(paid).toHaveLength(2);
    const status = voteStatus(await getUser(user.id), later);
    expect(status.canVote).toBe(false);
    expect(status.total).toBe(2);
    expect((await recordVote({ userId: '999999999999999999', voteId: 'x' })).status).toBe('unknown_user');
    expect((await auditLedger()).ok).toBe(true);
  });

  it('every webhook delivery lands in the panel vote log', async () => {
    const { listVoteLogs, voteSummary } = await import('../src/admin/queries.js');
    const user = await createTestUser();
    const credited = await recordVote({ userId: user.id, voteId: 'log-1' });
    await logVoteEvent({
      userId: user.id,
      status: credited.status,
      voteId: 'log-1',
      result: credited.result,
    });
    await logVoteEvent({ userId: user.id, status: 'duplicate', voteId: 'log-1' });
    await logVoteEvent({ userId: null, status: 'test' });
    const all = await listVoteLogs({ userId: user.id });
    expect(all.map((row) => row.after.status)).toEqual(['duplicate', 'credited']);
    expect((await listVoteLogs({ status: 'test' })).length).toBe(1);
    const summary = await voteSummary();
    expect(summary.day).toBeGreaterThanOrEqual(1);
    expect(summary.coinsWeek).toBeGreaterThan(0n);
  });

  it('vote reminders are their own opt-in', async () => {
    const user = await createTestUser();
    const on = await setVoteReminders(user.id, true);
    expect(on.enabled).toBe(true);
    let rows = await getDb().select().from(reminders).where(eq(reminders.userId, user.id));
    expect(rows.map((row) => row.kind)).toEqual(['vote']);
    await setVoteReminders(user.id, false);
    rows = await getDb()
      .select()
      .from(reminders)
      .where(and(eq(reminders.userId, user.id), eq(reminders.sent, false)));
    expect(rows).toHaveLength(0);
  });

  it('undelivered money notifications wait in the inbox', async () => {
    const user = await createTestUser();
    setNotifier({ notify: async () => ({ delivered: false, reason: 'discord-error' }) });
    expect(INBOX_TYPES.has('season_prize')).toBe(true);
    await notify('season_prize', { userId: user.id, rank: 1, amount: 1_000n, season: 1 });
    await notify('reminder', { userId: user.id, kind: 'daily' }); // not a money notification
    expect((await getUser(user.id)).flags.inbox).toHaveLength(1);
    const inbox = await takeInbox(user.id);
    expect(inbox).toEqual([expect.objectContaining({ type: 'season_prize' })]);
    expect(inbox[0].data.amount).toBe('1000');
    expect((await getUser(user.id)).flags.inbox).toBeUndefined();
    expect(await takeInbox(user.id)).toEqual([]);
    await mergeUserJson(null, user.id, 'settings', {});
  });
});
