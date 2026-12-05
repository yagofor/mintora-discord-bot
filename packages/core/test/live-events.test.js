import { companies, giveaways, guildConfigs, liveEvents } from '@mintora/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { TRIVIA } from '../src/content/live-events.js';
import { activeEffects } from '../src/effects/index.js';
import { countItem } from '../src/items/index.js';
import { auditLedger, getBalance, getUserBalances, post, sys, wallet } from '../src/ledger/index.js';
import { __setSettingsForTests } from '../src/settings/index.js';
import {
  createGiveaway,
  drawWinners,
  endGiveaway,
  markPlanned,
  plannedGiveaways,
  rerollGiveaway,
  toggleEntry,
} from '../src/support/giveaways.js';
import {
  answerEvent,
  bidAuction,
  claimChest,
  endLiveEvent,
  hitBoss,
  mathProblem,
  normalizeWord,
  planLiveEvent,
  scramble,
  startLiveEvent,
  votePrediction,
} from '../src/support/live-events.js';
import { updateUser } from '../src/users/index.js';
import { createRng } from '../src/util/random.js';
import { closeDb, createTestUser, dbAvailable, getDb, resetDatabase } from './helpers.js';

const fund = (id, amount) =>
  getDb().transaction((tx) => post(tx, [{ from: sys('treasury'), to: wallet(id), amount, type: 'test' }]));
const player = async (level = 20) => {
  const user = await createTestUser();
  await updateUser(null, user.id, { level });
  return user;
};
const walletOf = async (id) => (await getUserBalances(null, id)).wallet;
const expectAudit = async () => expect(await auditLedger()).toMatchObject({ ok: true });

describe('live event helpers', () => {
  it('math problems, scrambles and weighted draws', () => {
    const rng = createRng(4);
    for (let i = 0; i < 50; i++) {
      const problem = mathProblem(rng);
      const [a, b, c] = problem.text.match(/\d+/g).map(Number);
      const expected = problem.text.startsWith('(')
        ? (a - b) * c
        : problem.text.includes('+')
          ? a + b * c
          : a * b - c;
      expect(problem.answer).toBe(expected);
    }
    const word = 'treasury';
    const mixed = scramble(word, rng);
    expect(mixed).not.toBe(word);
    expect([...mixed].sort().join('')).toBe([...word].sort().join(''));
    expect(normalizeWord('  TeMettü ')).toBe('temettü');
    expect(normalizeWord('IHALE')).toBe(normalizeWord('ihale'));
    expect(normalizeWord('YATIRIMCI')).toBe(normalizeWord('yatırımcı'));
    const counts = { a: 0, b: 0 };
    for (let i = 0; i < 4_000; i++)
      counts[
        drawWinners(
          [
            { userId: 'a', weight: 2 },
            { userId: 'b', weight: 1 },
          ],
          1,
          rng,
        )[0]
      ]++;
    expect(counts.a / 4_000).toBeGreaterThan(0.6);
    expect(new Set(drawWinners([{ userId: 'a' }, { userId: 'b' }, { userId: 'c' }], 5, rng)).size).toBe(3);
  });
});

describe.skipIf(!dbAvailable())('giveaways & live events', () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => closeDb());

  it('giveaways: join/leave, requirements, payout from the events budget and reroll', async () => {
    const giveaway = await createGiveaway({
      guildId: 'g',
      channelId: 'c',
      title: 'Test',
      prize: { coins: 10_000 },
      winners: 2,
      durationMs: 60_000,
      requirements: { minLevel: 5 },
    });
    const players = [await player(), await player(), await player()];
    const rookie = await player(1);
    await expect(toggleEntry({ giveawayId: giveaway.id, userId: rookie.id })).rejects.toMatchObject({
      key: 'support:giveaways.errors.level',
    });
    for (const user of players)
      expect((await toggleEntry({ giveawayId: giveaway.id, userId: user.id })).entered).toBe(true);
    const left = await toggleEntry({ giveawayId: giveaway.id, userId: players[2].id });
    expect(left.entered).toBe(false);
    expect(left.giveaway.entriesCount).toBe(2);
    await toggleEntry({ giveawayId: giveaway.id, userId: players[2].id, booster: true });
    const budget = await getBalance(null, sys('events'));
    const { giveaway: ended, winners } = await endGiveaway({ giveawayId: giveaway.id });
    expect(ended.status).toBe('ended');
    expect(winners).toHaveLength(2);
    const paid = winners.reduce((sum, entry) => sum + BigInt(entry.coins), 0n);
    expect(await getBalance(null, sys('events'))).toBe(budget - paid);
    for (const entry of winners) expect(await walletOf(entry.userId)).toBe(BigInt(entry.coins));
    await expect(toggleEntry({ giveawayId: giveaway.id, userId: rookie.id })).rejects.toMatchObject({
      key: 'support:giveaways.errors.over',
    });
    const reroll = await rerollGiveaway({ giveawayId: giveaway.id });
    expect(reroll.winners).toHaveLength(1);
    expect(winners.map((entry) => entry.userId)).not.toContain(reroll.winners[0].userId);
    await expectAudit();
  });

  it('plans daily, weekly and milestone giveaways only once', async () => {
    __setSettingsForTests({ support: { activeHours: [0, 24] } });
    const now = new Date('2026-05-09T19:00:00Z'); // a Saturday evening
    await getDb()
      .insert(guildConfigs)
      .values(Array.from({ length: 100 }, (_, i) => ({ guildId: `guild-${i}` })));
    const specs = await plannedGiveaways({ now, rng: () => 0 });
    expect(specs.map((spec) => spec.kind).sort()).toEqual(['daily', 'milestone', 'weekly']);
    for (const spec of specs) await markPlanned(spec);
    expect(await plannedGiveaways({ now, rng: () => 0 })).toEqual([]);
    __setSettingsForTests({ support: { autoGiveaways: false } });
    expect(await plannedGiveaways({ now: new Date('2026-05-10T19:00:00Z'), rng: () => 0 })).toEqual([]);
  });

  it('trivia, math and word hunt: one try each, first correct answers win', async () => {
    const trivia = await startLiveEvent({ type: 'trivia', guildId: 'g', channelId: 'c', rng: createRng(2) });
    const right = trivia.state.order.indexOf(trivia.state.correct);
    const wrong = (right + 1) % 4;
    const users = [await player(), await player(), await player(), await player()];
    expect((await answerEvent({ eventId: trivia.id, userId: users[0].id, answer: wrong })).correct).toBe(
      false,
    );
    await expect(
      answerEvent({ eventId: trivia.id, userId: users[0].id, answer: right }),
    ).rejects.toMatchObject({ key: 'support:events.errors.answered' });
    let last;
    for (const user of users.slice(1))
      last = await answerEvent({ eventId: trivia.id, userId: user.id, answer: right });
    expect(last.rank).toBe(3);
    expect(last.finished).toBe(true);
    expect(last.event.status).toBe('ended');
    expect(TRIVIA.some((question) => question.key === trivia.state.question)).toBe(true);

    const math = await startLiveEvent({ type: 'math', guildId: 'g2', channelId: 'c' });
    expect(
      (await answerEvent({ eventId: math.id, userId: users[0].id, answer: String(math.state.answer) })).rank,
    ).toBe(1);
    const word = await startLiveEvent({ type: 'wordhunt', guildId: 'g3', channelId: 'c', locale: 'tr' });
    expect(
      (await answerEvent({ eventId: word.id, userId: users[1].id, answer: word.state.word.toUpperCase() }))
        .correct,
    ).toBe(true);
    await expectAudit();
  });

  it('treasure chest and boss fight', async () => {
    const [a, b] = [await player(), await player()];
    const chest = await startLiveEvent({ type: 'chest', guildId: 'g', channelId: 'c' });
    const won = await claimChest({ eventId: chest.id, userId: a.id });
    expect(won.amount).toBeGreaterThan(0n);
    await expect(claimChest({ eventId: chest.id, userId: b.id })).rejects.toMatchObject({
      key: 'support:events.errors.over',
    });

    const boss = await startLiveEvent({ type: 'boss', guildId: 'g2', channelId: 'c' });
    await getDb()
      .update(liveEvents)
      .set({ state: { ...boss.state, hp: 150, maxHp: 150 } })
      .where(eq(liveEvents.id, boss.id));
    const t0 = Date.now();
    await hitBoss({ eventId: boss.id, userId: a.id, now: t0, rng: () => 0.5 });
    await expect(hitBoss({ eventId: boss.id, userId: a.id, now: t0 + 1_000 })).rejects.toMatchObject({
      key: 'support:events.errors.cooldown',
    });
    const finish = await hitBoss({ eventId: boss.id, userId: b.id, now: t0 + 2_000, rng: () => 0.05 });
    expect(finish.defeated).toBe(true);
    const settled = await endLiveEvent({ eventId: boss.id });
    expect(settled.results.defeated).toBe(true);
    expect(settled.results.winners.map((entry) => entry.userId).sort()).toEqual([a.id, b.id].sort());
    await expectAudit();
  });

  it('stock prediction pays the players who guessed right', async () => {
    const [up, down] = [await player(), await player()];
    const event = await startLiveEvent({ type: 'prediction', guildId: 'g', channelId: 'c' });
    await votePrediction({ eventId: event.id, userId: up.id, side: 'up' });
    await votePrediction({ eventId: event.id, userId: down.id, side: 'down' });
    await expect(votePrediction({ eventId: event.id, userId: up.id, side: 'down' })).rejects.toMatchObject({
      key: 'support:events.errors.answered',
    });
    await getDb()
      .update(companies)
      .set({ price: event.state.startPrice * 1.1 })
      .where(eq(companies.ticker, event.state.ticker));
    const { results } = await endLiveEvent({ eventId: event.id });
    expect(results.outcome).toBe('up');
    expect(results.winners.map((entry) => entry.userId)).toEqual([up.id]);
    expect(await walletOf(down.id)).toBe(0n);
  });

  it('live auction: escrowed bids, refunds, minimum raise, anti-snipe and settlement', async () => {
    const [a, b] = [await player(), await player()];
    await fund(a.id, 10_000_000n);
    await fund(b.id, 10_000_000n);
    const event = await startLiveEvent({ type: 'auction', guildId: 'g', channelId: 'c' });
    const start = BigInt(event.state.startBid);
    await expect(bidAuction({ eventId: event.id, userId: a.id, amount: start - 1n })).rejects.toMatchObject({
      key: 'support:events.errors.bid_low',
    });
    await bidAuction({ eventId: event.id, userId: a.id, amount: start });
    expect(await getBalance(null, sys('escrow'))).toBe(start);
    await expectAudit();
    await expect(bidAuction({ eventId: event.id, userId: b.id, amount: start + 1n })).rejects.toMatchObject({
      key: 'support:events.errors.bid_low',
    });
    const late = event.endsAt.getTime() - 10_000;
    const outbid = await bidAuction({ eventId: event.id, userId: b.id, amount: start * 2n, now: late });
    expect(outbid.extended).toBe(true);
    expect(await walletOf(a.id)).toBe(10_000_000n);
    expect(await getBalance(null, sys('escrow'))).toBe(start * 2n);
    await expectAudit();
    const treasury = await getBalance(null, sys('treasury'));
    const { results } = await endLiveEvent({ eventId: event.id });
    expect(results.winners[0].userId).toBe(b.id);
    expect(await countItem(null, b.id, event.state.item)).toBe(1);
    expect(await getBalance(null, sys('escrow'))).toBe(0n);
    expect(await getBalance(null, sys('treasury'))).toBeGreaterThan(treasury);
    await expectAudit();
  });

  it('global bonus events start a time-boxed effect; the scheduler spaces events out', async () => {
    const effect = await startLiveEvent({ type: 'effect', guildId: 'g', channelId: 'c', rng: () => 0 });
    expect(activeEffects().some((entry) => entry.kind === effect.state.effect)).toBe(true);
    __setSettingsForTests({ support: { activeHours: [0, 24], eventIntervalMinutes: [60, 60] } });
    const now = new Date();
    expect(await planLiveEvent({ guildId: 'g-free', now })).toBeNull(); // first call schedules
    expect(
      await planLiveEvent({ guildId: 'g-free', now: new Date(now.getTime() + 41 * 60_000) }),
    ).toMatchObject({ type: expect.any(String) });
    expect(await planLiveEvent({ guildId: 'g-free', now: new Date(now.getTime() + 42 * 60_000) })).toBeNull();
    const [row] = await getDb().select().from(giveaways);
    expect(row).toBeUndefined();
  });
});
