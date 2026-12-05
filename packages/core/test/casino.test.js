import { casinoRounds, interactiveSessions, lotteries } from '@mintora/db';
import { desc, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { fairRng, nextRound, rotateSeeds, sha256, verifySeed } from '../src/casino/fair.js';
import * as games from '../src/casino/games.js';
import {
  balanceBankroll,
  blackjackAction,
  crashCashout,
  crashTick,
  highLowAction,
  minesAction,
  playInstant,
  setCasinoLimits,
  startBlackjack,
  startCrash,
  startHighLow,
  startMines,
} from '../src/casino/index.js';
import { casinoLimits } from '../src/casino/limits.js';
import { buyTickets, drawLottery, lotteryOverview, nextDrawAt } from '../src/casino/lottery.js';
import {
  acceptDuel,
  betOnRace,
  createDuel,
  createRace,
  declineDuel,
  resolveDuel,
  runRace,
} from '../src/casino/pvp.js';
import { auditLedger, getBalance, getUserBalances, post, sys, wallet } from '../src/ledger/index.js';
import { expireSessions } from '../src/sessions/expiry.js';
import { getSession } from '../src/sessions/index.js';
import { __setSettingsForTests } from '../src/settings/index.js';
import { getUser, updateUser } from '../src/users/index.js';
import { createRng } from '../src/util/random.js';
import { closeDb, createTestUser, dbAvailable, getDb, resetDatabase } from './helpers.js';

/* ───────────────────────────── Pure game maths ───────────────────────────── */

const monteCarlo = (rounds, play, seed = 42) => {
  const rng = createRng(seed);
  let paid = 0;
  for (let i = 0; i < rounds; i++) paid += play(rng);
  return paid / rounds;
};

describe('casino game maths', () => {
  it('coinflip, dice and roulette return their advertised RTP', () => {
    expect(monteCarlo(400_000, (rng) => games.coinflip(rng, { side: 'heads' }).multiplier)).toBeCloseTo(
      0.98,
      2,
    );
    for (const target of [5, 50, 90]) {
      for (const direction of ['under', 'over']) {
        const rtp = monteCarlo(400_000, (rng) => games.dice(rng, { target, direction }).multiplier, target);
        expect(Math.abs(rtp - 0.98)).toBeLessThan(target < 10 ? 0.03 : 0.01);
      }
    }
    expect(games.diceMultiplier(50)).toBe(1.96);
    expect(games.diceMultiplier(2)).toBe(49);
    expect(monteCarlo(400_000, (rng) => games.roulette(rng, { bet: 'red' }).multiplier)).toBeCloseTo(
      36 / 37,
      2,
    );
    expect(monteCarlo(400_000, (rng) => games.roulette(rng, { bet: 'dozen2' }).multiplier)).toBeCloseTo(
      36 / 37,
      1,
    );
  });

  it('slots, wheel and scratch cards have a house edge (exact)', () => {
    const total = games.SLOT_SYMBOLS.reduce((sum, entry) => sum + entry.weight, 0);
    const p = Object.fromEntries(games.SLOT_SYMBOLS.map((entry) => [entry.symbol, entry.weight / total]));
    let slotsRtp = 3 * p['🍒'] ** 2 * (1 - p['🍒']) * games.SLOT_TWO_CHERRIES;
    for (const [symbol, pay] of Object.entries(games.SLOT_PAYTABLE)) slotsRtp += p[symbol] ** 3 * pay;
    expect(slotsRtp).toBeGreaterThan(0.93);
    expect(slotsRtp).toBeLessThan(0.97);
    // the implementation matches the analytic value
    expect(Math.abs(monteCarlo(600_000, (rng) => games.slots(rng).multiplier, 7) - slotsRtp)).toBeLessThan(
      0.03,
    );

    const wheelTotal = games.WHEEL.reduce((sum, entry) => sum + entry.weight, 0);
    const wheelRtp = games.WHEEL.reduce(
      (sum, entry) => sum + (entry.weight / wheelTotal) * entry.multiplier,
      0,
    );
    expect(wheelRtp).toBeGreaterThan(0.94);
    expect(wheelRtp).toBeLessThan(0.98);
    expect(Math.abs(monteCarlo(300_000, (rng) => games.wheel(rng).multiplier) - wheelRtp)).toBeLessThan(0.01);

    const scratchRtp = games.SCRATCH_PRIZES.reduce((sum, entry) => sum + entry.chance * entry.prize, 0);
    expect(scratchRtp).toBeGreaterThan(0.8);
    expect(scratchRtp).toBeLessThan(0.9);
    expect(
      Math.abs(monteCarlo(300_000, (rng) => games.scratchCard(rng).multiplier) - scratchRtp),
    ).toBeLessThan(0.02);
  });

  it('scratch cards show exactly one triple on winners and none on losers', () => {
    const rng = createRng(3);
    for (let i = 0; i < 3_000; i++) {
      const card = games.scratchCard(rng);
      const counts = {};
      for (const symbol of card.grid) counts[symbol] = (counts[symbol] ?? 0) + 1;
      const triples = Object.entries(counts).filter(([, count]) => count >= 3);
      if (card.win) expect(triples).toEqual([[card.symbol, 3]]);
      else expect(triples).toEqual([]);
    }
  });

  it('crash pays 97% at any auto cash-out target', () => {
    for (const target of [1.5, 2, 10]) {
      const rtp = monteCarlo(400_000, (rng) => (games.crashPoint(rng) >= target ? target : 0), target * 10);
      expect(Math.abs(rtp - 0.97)).toBeLessThan(target >= 10 ? 0.05 : 0.01);
    }
    expect(games.crashMultiplierAt(0)).toBe(1);
    expect(games.crashMultiplierAt(games.crashTimeFor(2) + 1)).toBe(2);
  });

  it('mines and higher/lower never pay more than 98% in expectation', () => {
    for (let mines = 1; mines <= 20; mines++) {
      let survive = 1;
      for (let revealed = 1; revealed <= 25 - mines; revealed++) {
        survive *= (25 - mines - (revealed - 1)) / (25 - (revealed - 1));
        expect(survive * games.minesMultiplier(mines, revealed)).toBeLessThanOrEqual(0.98 + 1e-9);
        expect(games.minesMultiplier(mines, revealed)).toBeLessThanOrEqual(games.MINES_MAX);
      }
    }
    for (let rank = 0; rank < 13; rank++) {
      const odds = games.highLowOdds(rank);
      for (const probability of [odds.higher, odds.lower]) {
        if (probability > 0)
          expect(probability * games.highLowStep(probability)).toBeLessThanOrEqual(0.98 + 1e-9);
      }
    }
  });

  it('blackjack hand values and outcomes', () => {
    const card = (rank) => ({ rank, suit: 0 });
    expect(games.handValue([card(0), card(12)])).toEqual({ total: 21, soft: true });
    expect(games.handValue([card(0), card(0), card(8)])).toEqual({ total: 21, soft: true });
    expect(games.handValue([card(9), card(9), card(4)]).total).toBe(25);
    expect(games.blackjackOutcome([card(0), card(12)], [card(9), card(8)]).multiplier).toBe(2.5);
    expect(games.blackjackOutcome([card(9), card(8)], [card(9), card(8)]).result).toBe('push');
    expect(games.blackjackOutcome([card(9), card(9), card(4)], [card(9), card(8)]).result).toBe('bust');
    // dealer stands on soft 17
    expect(games.dealerPlay([card(0), card(5)], [card(9)])).toHaveLength(2);
    // a simple "hit below 17" strategy keeps the edge moderate
    const rtp = monteCarlo(40_000, (rng) => {
      const deck = games.shoe(rng, 2);
      const player = [deck.pop(), deck.pop()];
      const dealer = [deck.pop(), deck.pop()];
      if (!games.isBlackjack(player) && !games.isBlackjack(dealer)) {
        while (games.handValue(player).total < 17) player.push(deck.pop());
        if (games.handValue(player).total <= 21) games.dealerPlay(dealer, deck);
      }
      return games.blackjackOutcome(player, dealer).multiplier;
    });
    expect(rtp).toBeGreaterThan(0.9);
    expect(rtp).toBeLessThan(1);
  });

  it('race odds return 95% on every horse and winners follow the chances', () => {
    const rng = createRng(11);
    for (let i = 0; i < 200; i++) {
      const field = games.raceField(rng);
      expect(field.chances.reduce((sum, p) => sum + p, 0)).toBeCloseTo(1, 9);
      for (let lane = 0; lane < field.odds.length; lane++) {
        expect(field.chances[lane] * field.odds[lane]).toBeLessThanOrEqual(0.95 + 1e-9);
        expect(field.chances[lane] * field.odds[lane]).toBeGreaterThan(0.93);
      }
    }
    const field = { chances: [0.4, 0.25, 0.15, 0.1, 0.06, 0.04] };
    const wins = field.chances.map(() => 0);
    for (let i = 0; i < 50_000; i++) {
      const { winner, frames } = games.raceRun(rng, field.chances);
      wins[winner]++;
      if (i < 500) {
        const last = frames.at(-1);
        expect(last[winner]).toBe(1);
        expect(last.filter((value) => value >= 1)).toHaveLength(1);
        for (let lane = 0; lane < 6; lane++) {
          for (let step = 1; step < frames.length; step++)
            expect(frames[step][lane]).toBeGreaterThanOrEqual(frames[step - 1][lane]);
        }
      }
    }
    wins.forEach((count, lane) => {
      expect(Math.abs(count / 50_000 - field.chances[lane])).toBeLessThan(0.01);
    });
  });

  it('provably fair streams are deterministic and verifiable', () => {
    const seeds = { serverSeed: 'a'.repeat(64), clientSeed: 'client', nonce: 7 };
    const a = fairRng(seeds);
    const b = fairRng(seeds);
    const first = Array.from({ length: 20 }, () => a());
    expect(Array.from({ length: 20 }, () => b())).toEqual(first);
    expect(first.every((value) => value >= 0 && value < 1)).toBe(true);
    const other = fairRng({ ...seeds, nonce: 8 });
    expect(other()).not.toBe(first[0]);
    expect(verifySeed('abc', sha256('abc'))).toBe(true);
    expect(verifySeed('abd', sha256('abc'))).toBe(false);
  });

  it('next lottery draw is a Sunday evening at least an hour away', () => {
    const now = new Date('2026-03-04T12:00:00Z');
    const draw = nextDrawAt(now);
    expect(draw.getTime()).toBeGreaterThan(now.getTime() + 3_600_000);
    expect(draw.getTime() - now.getTime()).toBeLessThanOrEqual(8 * 86_400_000);
    const justBefore = new Date(draw.getTime() - 10 * 60_000);
    expect(nextDrawAt(justBefore).getTime() - draw.getTime()).toBe(7 * 86_400_000);
  });
});

/* ───────────────────────────── Services ───────────────────────────── */

let op = 0;
const nextOp = () => `cs-${++op}`;
const fund = (ref, amount) =>
  getDb().transaction((tx) => post(tx, [{ from: sys('treasury'), to: ref, amount, type: 'test' }]));
const player = async ({ level = 25, cash = 100_000n } = {}) => {
  const user = await createTestUser();
  await updateUser(null, user.id, { level, createdAt: new Date(Date.now() - 60 * 86_400_000) });
  if (cash > 0n) await fund(wallet(user.id), cash);
  return getUser(user.id);
};
const walletOf = async (id) => (await getUserBalances(null, id)).wallet;
const expectAudit = async () => {
  const audit = await auditLedger();
  expect(audit).toMatchObject({ ok: true });
};
const expire = async (sessionId) =>
  getDb()
    .update(interactiveSessions)
    .set({ expiresAt: new Date(Date.now() - 1_000) })
    .where(eq(interactiveSessions.id, sessionId));

describe.skipIf(!dbAvailable())('casino services', () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => closeDb());

  it('instant games settle against the bankroll and can be verified after rotating seeds', async () => {
    const user = await player();
    const bankroll = await getBalance(null, sys('casino'));
    let net = 0n;
    for (let i = 0; i < 12; i++) {
      const round = await playInstant({
        userId: user.id,
        game: 'coinflip',
        bet: 1_000n,
        params: { side: 'heads' },
        operationId: nextOp(),
      });
      expect([0n, 1_960n]).toContain(round.payout);
      net += round.net;
    }
    expect(await walletOf(user.id)).toBe(100_000n + net);
    expect(await getBalance(null, sys('casino'))).toBe(bankroll - net);
    await expectAudit();

    // reveal the seed and replay every round
    const rows = await getDb()
      .select()
      .from(casinoRounds)
      .where(eq(casinoRounds.userId, user.id))
      .orderBy(casinoRounds.id);
    expect(rows).toHaveLength(12);
    const rotated = await rotateSeeds(null, user.id);
    expect(verifySeed(rotated.previousServerSeed, rows[0].serverSeedHash)).toBe(true);
    for (const row of rows) {
      const replay = games.coinflip(
        fairRng({ serverSeed: rotated.previousServerSeed, clientSeed: row.clientSeed, nonce: row.nonce }),
        { side: 'heads' },
      );
      expect(replay.result).toBe(row.result.result);
    }
    expect(rows.map((row) => row.nonce)).toEqual(Array.from({ length: 12 }, (_, i) => i));
  });

  it('dice, roulette, wheel and scratch pay according to their result', async () => {
    const user = await player();
    const cases = [
      ['dice', { target: 30, direction: 'over' }],
      ['roulette', { bet: 'number', number: 17 }],
      ['wheel', {}],
      ['scratch', {}],
    ];
    for (const [game, params] of cases) {
      const round = await playInstant({ userId: user.id, game, bet: 500n, params, operationId: nextOp() });
      expect(round.payout).toBe(BigInt(Math.floor(500 * round.result.multiplier)));
    }
    await expect(
      playInstant({
        userId: user.id,
        game: 'roulette',
        bet: 500n,
        params: { bet: 'number', number: 40 },
        operationId: nextOp(),
      }),
    ).rejects.toThrow();
    await expectAudit();
  });

  it('slots feed the progressive jackpot', async () => {
    const user = await player();
    const before = await getBalance(null, sys('jackpot'));
    for (let i = 0; i < 5; i++)
      await playInstant({ userId: user.id, game: 'slots', bet: 2_000n, operationId: nextOp() });
    expect(await getBalance(null, sys('jackpot'))).toBe(before + 5n * 20n);
    await expectAudit();
  });

  it('enforces minimum, VIP maximum, bankroll and idempotency', async () => {
    const user = await player({ level: 1, cash: 1_000_000n });
    await expect(
      playInstant({ userId: user.id, game: 'wheel', bet: 1n, operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'errors:minimum_amount' });
    await expect(
      playInstant({ userId: user.id, game: 'wheel', bet: 900_000n, operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'casino:errors.max_bet' });
    // drain the bankroll: 1% of it can no longer cover a 36× number bet
    const bankroll = await getBalance(null, sys('casino'));
    await getDb().transaction((tx) =>
      post(tx, [{ from: sys('casino'), to: sys('treasury'), amount: bankroll - 100_000n, type: 'test' }]),
    );
    await expect(
      playInstant({
        userId: user.id,
        game: 'roulette',
        bet: 10_000n,
        params: { bet: 'number', number: 3 },
        operationId: nextOp(),
      }),
    ).rejects.toMatchObject({ key: 'casino:errors.bankroll' });
    const id = nextOp();
    await playInstant({
      userId: user.id,
      game: 'coinflip',
      bet: 100n,
      params: { side: 'tails' },
      operationId: id,
    });
    await expect(
      playInstant({
        userId: user.id,
        game: 'coinflip',
        bet: 100n,
        params: { side: 'tails' },
        operationId: id,
      }),
    ).rejects.toThrow();
    await expectAudit();
  });

  it('responsible gaming: loss limits (24 h cooling-off to loosen) and self-exclusion', async () => {
    const user = await player();
    let result = await setCasinoLimits({ userId: user.id, dailyLossLimit: 1_000n });
    expect(result.applied).toBe(true);
    await expect(
      playInstant({ userId: user.id, game: 'wheel', bet: 1_500n, operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'casino:errors.loss_limit' });
    result = await setCasinoLimits({ userId: user.id, dailyLossLimit: null });
    expect(result.applied).toBe(false);
    expect(result.pendingAt.getTime()).toBeGreaterThan(Date.now() + 23 * 3_600_000);
    expect(result.limits.dailyLossLimit).toBe(1_000n);
    await expect(
      playInstant({ userId: user.id, game: 'wheel', bet: 1_500n, operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'casino:errors.loss_limit' });
    // tightening is immediate
    result = await setCasinoLimits({ userId: user.id, dailyLossLimit: 500n });
    expect(result.applied).toBe(true);
    expect((await casinoLimits(null, await getUser(user.id))).dailyLossLimit).toBe(500n);

    await setCasinoLimits({ userId: user.id, excludeDays: 7 });
    await setCasinoLimits({ userId: user.id, excludeDays: 1 }); // cannot be shortened
    const limits = await casinoLimits(null, await getUser(user.id));
    expect(limits.excludedUntil.getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    await expect(
      playInstant({ userId: user.id, game: 'wheel', bet: 100n, operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'casino:errors.excluded' });
    await expect(buyTickets({ userId: user.id, count: 1, operationId: nextOp() })).rejects.toMatchObject({
      key: 'casino:errors.excluded',
    });
  });

  it('blackjack: escrow while playing, settlement on stand', async () => {
    const user = await player();
    let started = await startBlackjack({ userId: user.id, bet: 1_000n, operationId: nextOp() });
    for (let tries = 0; started.finished && tries < 10; tries++) {
      started = await startBlackjack({ userId: user.id, bet: 1_000n, operationId: nextOp() });
    }
    expect(started.finished).toBe(false);
    await expect(
      startBlackjack({ userId: user.id, bet: 1_000n, operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'casino:errors.already_playing' });
    expect(await getBalance(null, sys('escrow'))).toBe(1_000n);
    await expectAudit();
    const done = await blackjackAction({ userId: user.id, sessionId: started.session.id, action: 'stand' });
    expect(done.finished).toBe(true);
    const state = done.session.state;
    expect(games.blackjackOutcome(state.player, state.dealer).multiplier * 1_000).toBe(Number(done.payout));
    expect(await getBalance(null, sys('escrow'))).toBe(0n);
    await expect(
      blackjackAction({ userId: user.id, sessionId: started.session.id, action: 'hit' }),
    ).rejects.toMatchObject({ key: 'errors.session_expired' });
    await expectAudit();
  });

  it('blackjack: doubling takes a second stake', async () => {
    const user = await player();
    let started = await startBlackjack({ userId: user.id, bet: 1_000n, operationId: nextOp() });
    while (started.finished)
      started = await startBlackjack({ userId: user.id, bet: 1_000n, operationId: nextOp() });
    const done = await blackjackAction({ userId: user.id, sessionId: started.session.id, action: 'double' });
    expect(done.bet).toBe(2_000n);
    expect(done.session.state.player).toHaveLength(3);
    await expectAudit();
  });

  it('mines: safe reveals cash out at the multiplier, a mine loses the bet', async () => {
    const user = await player();
    const { session } = await startMines({ userId: user.id, bet: 1_000n, mines: 20, operationId: nextOp() });
    const safe = Array.from({ length: 25 }, (_, i) => i).find((cell) => !session.state.mines.includes(cell));
    const step = await minesAction({ userId: user.id, sessionId: session.id, action: String(safe) });
    expect(step.multiplier).toBe(games.minesMultiplier(20, 1));
    const cashed = await minesAction({ userId: user.id, sessionId: session.id, action: 'cashout' });
    expect(cashed.payout).toBe(BigInt(Math.floor(1_000 * games.minesMultiplier(20, 1))));

    const second = await startMines({ userId: user.id, bet: 1_000n, mines: 3, operationId: nextOp() });
    await expect(
      minesAction({ userId: user.id, sessionId: second.session.id, action: 'cashout' }),
    ).rejects.toMatchObject({ key: 'casino:errors.reveal_first' });
    const boom = await minesAction({
      userId: user.id,
      sessionId: second.session.id,
      action: String(second.session.state.mines[0]),
    });
    expect(boom.payout).toBe(0n);
    expect(boom.session.state.hit).toBe(second.session.state.mines[0]);
    await expectAudit();
  });

  it('mines stops automatically at the maximum multiplier', async () => {
    const user = await player();
    const { session } = await startMines({ userId: user.id, bet: 100n, mines: 20, operationId: nextOp() });
    const safe = Array.from({ length: 25 }, (_, i) => i).filter(
      (cell) => !session.state.mines.includes(cell),
    );
    let result;
    for (const cell of safe) {
      result = await minesAction({ userId: user.id, sessionId: session.id, action: String(cell) });
      if (result.finished) break;
    }
    expect(result.finished).toBe(true);
    expect(result.payout).toBe(BigInt(Math.floor(100 * games.MINES_MAX)));
    await expectAudit();
  });

  it('higher/lower: correct guesses compound the multiplier', async () => {
    const user = await player();
    const { session } = await startHighLow({ userId: user.id, bet: 1_000n, operationId: nextOp() });
    const { cards } = session.state;
    let multiplier = 1;
    let index = 0;
    let last;
    for (; index < 3; index++) {
      const current = cards[index];
      const next = cards[index + 1];
      if (next.rank === current.rank) break;
      const action = next.rank > current.rank ? 'higher' : 'lower';
      const odds = games.highLowOdds(current.rank);
      multiplier = Math.min(
        games.HIGHLOW_MAX,
        Math.floor(multiplier * games.highLowStep(action === 'higher' ? odds.higher : odds.lower) * 100) /
          100,
      );
      last = await highLowAction({ userId: user.id, sessionId: session.id, action });
      if (last.finished) break;
    }
    if (!last) {
      // first two cards tie: any guess loses
      const lost = await highLowAction({
        userId: user.id,
        sessionId: session.id,
        action: cards[0].rank === 12 ? 'lower' : 'higher',
      });
      expect(lost.payout).toBe(0n);
    } else if (!last.finished) {
      const cashed = await highLowAction({ userId: user.id, sessionId: session.id, action: 'cashout' });
      expect(cashed.payout).toBe(BigInt(Math.floor(1_000 * multiplier)));
    }
    await expectAudit();
  });

  it('crash: cash out before the crash point wins, after it loses, auto cash out settles itself', async () => {
    const user = await player({ cash: 500_000n });
    const start = async (options = {}) => {
      for (;;) {
        const started = await startCrash({ userId: user.id, bet: 1_000n, operationId: nextOp(), ...options });
        if (!started.finished) return started.session;
        expect(started.payout).toBe(0n); // instant bust
      }
    };
    let session = await start();
    const { crashAt, startedAt } = session.state;
    const target = Math.max(1, Math.floor(((crashAt - 1) / 2 + 1) * 100) / 100);
    let result = await crashCashout({
      userId: user.id,
      sessionId: session.id,
      now: startedAt + games.crashTimeFor(target) + 5,
    });
    expect(Number(result.payout)).toBeGreaterThanOrEqual(1_000);
    expect(result.session.state.cashedAt).toBeLessThanOrEqual(crashAt);

    session = await start();
    result = await crashCashout({
      userId: user.id,
      sessionId: session.id,
      now: session.state.startedAt + games.crashTimeFor(session.state.crashAt + 0.5) + 50,
    });
    expect(result.payout).toBe(0n);
    expect(result.session.state.crashed).toBe(true);

    session = await start({ autoCashout: 1.01 });
    const pending = await crashTick({ sessionId: session.id, now: session.state.startedAt });
    expect(pending.finished).toBe(false);
    result = await crashTick({ sessionId: session.id, now: session.state.startedAt + 60_000 });
    expect(result.payout).toBe(1_010n);
    await expectAudit();
  });

  it('abandoned games are resolved on expiry, never refunded for free', async () => {
    const user = await player();
    const { session } = await startMines({ userId: user.id, bet: 1_000n, mines: 10, operationId: nextOp() });
    const safe = Array.from({ length: 25 }, (_, i) => i).find((cell) => !session.state.mines.includes(cell));
    await minesAction({ userId: user.id, sessionId: session.id, action: String(safe) });
    const crash = (await startCrash({ userId: user.id, bet: 1_000n, operationId: nextOp() })).session;
    await expire(session.id);
    if (crash.status === 'active') await expire(crash.id);
    const before = await walletOf(user.id);
    expect(await expireSessions()).toBeGreaterThanOrEqual(1);
    const mines = await getSession(null, session.id);
    expect(mines.status).toBe('expired');
    expect(BigInt(mines.state.payout)).toBe(BigInt(Math.floor(1_000 * games.minesMultiplier(10, 1))));
    expect(await walletOf(user.id)).toBe(before + BigInt(mines.state.payout));
    if (crash.status === 'active') expect((await getSession(null, crash.id)).state.crashed).toBe(true);
    expect(await getBalance(null, sys('escrow'))).toBe(0n);
    await expectAudit();
  });

  it('lottery: tickets split into pot / treasury / burn, the draw pays the pot and seeds the next round', async () => {
    __setSettingsForTests({ lottery: { minPot: 0 } });
    const a = await player();
    const b = await player();
    const supplyBefore = (await auditLedger()).supply;
    const bought = await buyTickets({ userId: a.id, count: 3, operationId: nextOp() });
    expect(bought.total).toBe(1_500n);
    await buyTickets({ userId: b.id, count: 1, operationId: nextOp() });
    await expect(buyTickets({ userId: b.id, count: 100, operationId: nextOp() })).rejects.toMatchObject({
      key: 'casino:lottery.max',
    });
    const overview = await lotteryOverview(a.id);
    expect(overview.mine).toBe(3);
    expect(overview.lottery.totalTickets).toBe(4);
    expect(overview.pot).toBe(1_400n);
    expect((await auditLedger()).supply).toBe(supplyBefore - 200n);

    __setSettingsForTests({ lottery: { minPot: 5_000 } });
    const before = { a: await walletOf(a.id), b: await walletOf(b.id) };
    const draw = await drawLottery({ force: true });
    expect([a.id, b.id]).toContain(draw.winner);
    expect(draw.pot).toBe(1_400n);
    expect((await walletOf(draw.winner)) - before[draw.winner === a.id ? 'a' : 'b']).toBe(1_400n);
    expect(draw.next.status).toBe('open');
    expect(await getBalance(null, sys('lottery'))).toBe(draw.seeded);
    expect(draw.seeded).toBe(5_000n);
    const [drawn] = await getDb().select().from(lotteries).where(eq(lotteries.id, draw.lottery.id));
    expect(drawn.status).toBe('drawn');
    expect(await drawLottery()).toBeNull(); // next round is not due yet
    await expectAudit();
  });

  it('duels: escrow both stakes, pay the seeded winner minus rake, refund on decline and expiry', async () => {
    const a = await player();
    const b = await player();
    const duel = await createDuel({
      challengerId: a.id,
      opponentId: b.id,
      amount: 10_000n,
      game: 'dice',
      operationId: nextOp(),
    });
    expect(await walletOf(a.id)).toBe(90_000n);
    await expect(acceptDuel({ sessionId: duel.id, userId: a.id })).rejects.toMatchObject({
      key: 'errors:not_your_session',
    });
    const result = await acceptDuel({ sessionId: duel.id, userId: b.id });
    expect(result.prize).toBe(19_400n);
    expect(result.rake).toBe(600n);
    const expected = resolveDuel(duel.state.seed, 'dice', a.id, b.id);
    expect(result.winner).toBe(expected.challengerWins ? a.id : b.id);
    expect(sha256(result.session.state.seed)).toBe(duel.state.seedHash);
    expect((await walletOf(result.winner)) + (await walletOf(result.loser))).toBe(200_000n - 600n);
    await expectAudit();

    const declined = await createDuel({
      challengerId: a.id,
      opponentId: b.id,
      amount: 1_000n,
      operationId: nextOp(),
    });
    const walletA = await walletOf(a.id);
    await declineDuel({ sessionId: declined.id, userId: b.id });
    expect(await walletOf(a.id)).toBe(walletA + 1_000n);

    const abandoned = await createDuel({
      challengerId: a.id,
      opponentId: b.id,
      amount: 1_000n,
      operationId: nextOp(),
    });
    await expire(abandoned.id);
    await expireSessions();
    expect(await walletOf(a.id)).toBe(walletA + 1_000n);
    await expect(
      createDuel({ challengerId: a.id, opponentId: a.id, amount: 1_000n, operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'errors:self_target' });
    await expectAudit();
  });

  it('horse races: fixed odds, provably fair winner, refunds if never run', async () => {
    const host = await player();
    const a = await player();
    const b = await player();
    const race = await createRace({ hostId: host.id, channelId: 'chan-1' });
    await expect(createRace({ hostId: a.id, channelId: 'chan-1' })).rejects.toMatchObject({
      key: 'casino:race.already_running',
    });
    await betOnRace({ sessionId: race.id, userId: a.id, horse: 0, amount: 1_000n, operationId: nextOp() });
    await betOnRace({ sessionId: race.id, userId: b.id, horse: 3, amount: 2_000n, operationId: nextOp() });
    await betOnRace({ sessionId: race.id, userId: b.id, horse: 0, amount: 500n, operationId: nextOp() });
    expect(await getBalance(null, sys('escrow'))).toBe(3_500n);
    await expectAudit();
    await expect(runRace({ sessionId: race.id })).rejects.toMatchObject({ key: 'casino:race.not_yet' });
    await expect(runRace({ sessionId: race.id, userId: a.id })).rejects.toMatchObject({
      key: 'errors:not_your_session',
    });
    const before = { a: await walletOf(a.id), b: await walletOf(b.id) };
    const result = await runRace({ sessionId: race.id, userId: host.id });
    const expected = games.raceRun(
      fairRng({ serverSeed: race.state.seed, clientSeed: 'race', nonce: 0 }),
      race.state.field.chances,
    );
    expect(result.winner).toBe(expected.winner);
    const odds = race.state.field.odds;
    const payoutOf = (bets) =>
      bets.reduce(
        (sum, [horse, amount]) =>
          sum + (horse === result.winner ? BigInt(Math.floor(amount * odds[horse])) : 0n),
        0n,
      );
    expect((await walletOf(a.id)) - before.a).toBe(payoutOf([[0, 1_000]]));
    expect((await walletOf(b.id)) - before.b).toBe(
      payoutOf([
        [3, 2_000],
        [0, 500],
      ]),
    );
    expect(await getBalance(null, sys('escrow'))).toBe(0n);
    await expect(
      betOnRace({ sessionId: race.id, userId: a.id, horse: 1, amount: 1_000n, operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'errors.session_expired' });
    await expectAudit();

    const stale = await createRace({ hostId: host.id, channelId: 'chan-2' });
    await betOnRace({ sessionId: stale.id, userId: a.id, horse: 2, amount: 1_000n, operationId: nextOp() });
    const walletA = await walletOf(a.id);
    await expire(stale.id);
    await expireSessions();
    expect(await walletOf(a.id)).toBe(walletA + 1_000n);
    await expectAudit();
  });

  it('balances the bankroll toward its target', async () => {
    await fund(sys('casino'), 1_000_000_000n);
    const swept = await balanceBankroll();
    expect(swept.swept).toBeGreaterThan(0n);
    const bankroll = await getBalance(null, sys('casino'));
    await getDb().transaction((tx) =>
      post(tx, [{ from: sys('casino'), to: sys('treasury'), amount: bankroll - 1_000n, type: 'test' }]),
    );
    const topped = await balanceBankroll();
    expect(topped.toppedUp).toBeGreaterThan(0n);
    await expectAudit();
  });

  it('records rounds with seeds for the history', async () => {
    const user = await player();
    await getDb().transaction((tx) => nextRound(tx, user.id));
    await playInstant({ userId: user.id, game: 'wheel', bet: 100n, operationId: nextOp() });
    const [row] = await getDb()
      .select()
      .from(casinoRounds)
      .where(eq(casinoRounds.userId, user.id))
      .orderBy(desc(casinoRounds.id))
      .limit(1);
    expect(row.nonce).toBe(1);
    expect(row.serverSeedHash).toHaveLength(64);
  });
});
