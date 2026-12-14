import { casinoRounds } from '@mintora/db';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { getDb, one } from '../db.js';
import { AppError, ValidationError } from '../errors.js';
import { claimOperation, getBalance, post, sys, wallet } from '../ledger/index.js';
import { createNews } from '../news/index.js';
import { onSessionExpire } from '../sessions/expiry.js';
import { createSession, findActiveSession, requireActiveSession, updateSession } from '../sessions/index.js';
import { setting } from '../settings/index.js';
import { lockUser } from '../users/index.js';
import { mulRate } from '../util/money.js';
import { fairRng, nextRound } from './fair.js';
import * as games from './games.js';
import { assertBet, assertCasinoUnlocked } from './limits.js';
import { logRound, settlementLegs } from './settle.js';

export * as casinoGames from './games.js';
export {
  casinoLimits,
  effectiveLossLimit,
  lossToday,
  maxBetFor,
  minBet,
  setCasinoLimits,
  vipTier,
} from './limits.js';

/**
 * House games. Every round draws its randomness from the player's provably
 * fair seed pair; wins are paid from (and losses go to) the casino bankroll,
 * which is a finite system account — the house can run dry, never mint.
 */

export const INSTANT_GAMES = Object.freeze(['coinflip', 'dice', 'slots', 'roulette', 'wheel', 'scratch']);
export const SESSION_GAMES = Object.freeze(['blackjack', 'mines', 'highlow', 'crash']);

/* ───────────────────────────── Instant games ───────────────────────────── */

const INSTANT = {
  coinflip: (rng, params) => games.coinflip(rng, params),
  dice: (rng, params) => games.dice(rng, params),
  slots: (rng) => games.slots(rng),
  roulette: (rng, params) => games.roulette(rng, params),
  wheel: (rng) => games.wheel(rng),
  scratch: (rng) => games.scratchCard(rng),
};

/** Multiplier used for the bankroll check of an instant game. */
export function maxMultiplierFor(game, params = {}) {
  if (game === 'dice') return games.diceMultiplier(params.target ?? 50);
  if (game === 'roulette')
    return params.bet === 'number' ? 36 : String(params.bet ?? '').startsWith('dozen') ? 3 : 2;
  // The rarest top prizes (slots 7️⃣/💎, scratch 👑) would make the limit absurdly
  // small; the bankroll is sized on the next tier down instead.
  if (game === 'slots') return games.SLOT_PAYTABLE['⭐'];
  if (game === 'scratch') return games.SCRATCH_PRIZES.at(-2).prize;
  return games.MAX_MULTIPLIER[game];
}

function validateParams(game, params) {
  if (game === 'coinflip' && !['heads', 'tails'].includes(params.side))
    throw new ValidationError('errors:invalid_input');
  if (game === 'roulette') {
    if (!games.ROULETTE_BETS.includes(params.bet)) throw new ValidationError('errors:invalid_input');
    if (
      params.bet === 'number' &&
      !(Number.isInteger(Number(params.number)) && params.number >= 0 && params.number <= 36)
    ) {
      throw new ValidationError('errors:invalid_input');
    }
  }
}

/**
 * Plays a single-step game. Win/loss moves money between the wallet and the
 * casino bankroll; slots feed and can win the progressive jackpot.
 */
export async function playInstant({ userId, game, bet, params = {}, operationId, guildId }) {
  if (!INSTANT[game]) throw new ValidationError('errors:invalid_input');
  if (typeof bet !== 'bigint' || bet <= 0n) throw new ValidationError('errors:invalid_amount');
  validateParams(game, params);
  const outcome = await getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, `casino_${game}`, userId);
    const user = await lockUser(tx, userId);
    assertCasinoUnlocked(user);
    await assertBet(tx, user, bet, maxMultiplierFor(game, params));
    const seeds = await nextRound(tx, user.id);
    const result = INSTANT[game](fairRng(seeds), params);
    let payout = BigInt(Math.floor(Number(bet) * result.multiplier));
    const legs = settlementLegs(user.id, bet, payout, 'wallet', game);
    let jackpot = 0n;
    if (game === 'slots') {
      const contribution = mulRate(bet, setting('casino').jackpotShare);
      if (contribution > 0n)
        legs.push({ from: sys('casino'), to: sys('jackpot'), amount: contribution, type: 'jackpot_feed' });
      if (result.jackpot) {
        jackpot = await getBalance(tx, sys('jackpot'));
        if (jackpot > 0n)
          legs.push({ from: sys('jackpot'), to: wallet(user.id), amount: jackpot, type: 'jackpot_win' });
      }
    }
    await post(tx, legs, { userId: user.id, guildId });
    payout += jackpot;
    const xp = await logRound(tx, {
      user,
      game,
      bet,
      payout,
      multiplier: result.multiplier,
      result,
      seeds,
      guildId,
    });
    return {
      game,
      bet,
      payout,
      net: payout - bet,
      result,
      jackpot,
      xp,
      seeds: { serverSeedHash: seeds.serverSeedHash, clientSeed: seeds.clientSeed, nonce: seeds.nonce },
    };
  });
  if (outcome.jackpot > 0n) {
    await createNews(null, {
      kind: 'record',
      headlineKey: 'news:jackpot',
      params: { amount: outcome.jackpot },
      data: { game, bet, user: String(userId) },
      importance: 2,
      ttlHours: 48,
    });
  }
  return outcome;
}

/* ───────────────────────────── Session games ───────────────────────────── */

async function openGame(
  tx,
  { user, game, bet, maxMultiplier, guildId, channelId, build, ttlMs = 5 * 60_000 },
) {
  if (typeof bet !== 'bigint' || bet <= 0n) throw new ValidationError('errors:invalid_amount');
  assertCasinoUnlocked(user);
  const running = await findActiveSession(tx, user.id, `casino_${game}`);
  if (running) throw new AppError('casino:errors.already_playing');
  await assertBet(tx, user, bet, maxMultiplier);
  const seeds = await nextRound(tx, user.id);
  const state = build(fairRng(seeds));
  await post(
    tx,
    [{ from: wallet(user.id), to: sys('escrow'), amount: bet, type: 'casino_bet', meta: { game } }],
    { userId: user.id, guildId },
  );
  return createSession(tx, {
    userId: user.id,
    kind: `casino_${game}`,
    state: {
      game,
      bet: bet.toString(),
      ...state,
      seeds: { serverSeedHash: seeds.serverSeedHash, clientSeed: seeds.clientSeed, nonce: seeds.nonce },
    },
    escrow: bet,
    ttlMs,
    guildId,
    channelId,
  });
}

async function closeGame(tx, session, multiplier, extraState = {}) {
  const user = await lockUser(tx, session.userId);
  const state = { ...session.state, ...extraState };
  const bet = BigInt(state.bet);
  const payout = BigInt(Math.floor(Number(bet) * multiplier));
  await post(tx, settlementLegs(user.id, bet, payout, 'escrow', state.game), {
    userId: user.id,
    guildId: session.guildId,
  });
  const xp = await logRound(tx, {
    user,
    game: state.game,
    bet,
    payout,
    multiplier,
    result: summarize(state),
    seeds: state.seeds,
    guildId: session.guildId,
  });
  const closed = await updateSession(tx, session.id, {
    status: 'settled',
    escrow: 0n,
    state: { ...state, finished: true, payout: payout.toString(), multiplier },
  });
  return { session: closed, bet, payout, net: payout - bet, finished: true, xp };
}

/** Compact, non-secret summary stored in the round history. */
function summarize(state) {
  switch (state.game) {
    case 'blackjack':
      return { player: state.player, dealer: state.dealer, outcome: state.outcome, doubled: state.doubled };
    case 'mines':
      return { mines: state.mines, revealed: state.revealed, hit: state.hit ?? null };
    case 'highlow':
      return { cards: state.cards.slice(0, state.index + 1), steps: state.index };
    case 'crash':
      return { crashAt: state.crashAt, cashedAt: state.cashedAt ?? null };
    default:
      return {};
  }
}

/* Blackjack ─ 2 decks, dealer stands on soft 17, blackjack pays 3:2, double on two cards. */

export async function startBlackjack({ userId, bet, operationId, guildId, channelId }) {
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'casino_blackjack', userId);
    const user = await lockUser(tx, userId);
    const session = await openGame(tx, {
      user,
      game: 'blackjack',
      bet,
      maxMultiplier: games.MAX_MULTIPLIER.blackjack,
      guildId,
      channelId,
      build: (rng) => {
        const deck = games.shoe(rng, 2);
        const player = [deck.pop(), deck.pop()];
        const dealer = [deck.pop(), deck.pop()];
        return { deck, player, dealer, doubled: false };
      },
    });
    const { player, dealer } = session.state;
    if (games.isBlackjack(player) || games.isBlackjack(dealer)) {
      const outcome = games.blackjackOutcome(player, dealer);
      return closeGame(tx, session, outcome.multiplier, { outcome: outcome.result });
    }
    return { session, finished: false };
  });
}

export async function blackjackAction({ userId, sessionId, action }) {
  if (!['hit', 'stand', 'double'].includes(action)) throw new ValidationError('errors:invalid_input');
  return getDb().transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, {
      forUpdate: true,
      userId,
      kind: 'casino_blackjack',
    });
    const state = structuredClone(session.state);
    if (action === 'double') {
      if (state.player.length !== 2 || state.doubled) throw new AppError('casino:errors.cannot_double');
      const user = await lockUser(tx, userId);
      const bet = BigInt(state.bet);
      await assertBet(tx, user, bet * 2n, 2);
      await post(
        tx,
        [
          {
            from: wallet(user.id),
            to: sys('escrow'),
            amount: bet,
            type: 'casino_bet',
            meta: { game: 'blackjack', double: true },
          },
        ],
        {
          userId: user.id,
        },
      );
      state.bet = (bet * 2n).toString();
      state.doubled = true;
      state.player.push(state.deck.pop());
    } else if (action === 'hit') {
      state.player.push(state.deck.pop());
      const total = games.handValue(state.player).total;
      if (total < 21) {
        const updated = await updateSession(tx, session.id, { state });
        return { session: updated, finished: false };
      }
    }
    if (games.handValue(state.player).total <= 21) games.dealerPlay(state.dealer, state.deck);
    // the doubled stake is already in `state.bet`, so the multiplier stays relative to it
    const outcome = games.blackjackOutcome(state.player, state.dealer);
    return closeGame(tx, { ...session, state }, outcome.multiplier, { outcome: outcome.result });
  });
}

/* Mines ─ 5×5 grid, 1–20 mines, cash out any time (max 50×). */

export async function startMines({ userId, bet, mines, operationId, guildId, channelId }) {
  const count = Math.min(20, Math.max(1, Math.round(Number(mines) || 3)));
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'casino_mines', userId);
    const user = await lockUser(tx, userId);
    const session = await openGame(tx, {
      user,
      game: 'mines',
      bet,
      maxMultiplier: games.MINES_MAX,
      guildId,
      channelId,
      build: (rng) => ({ mines: games.minesLayout(rng, count), count, revealed: [] }),
    });
    return { session, finished: false };
  });
}

export async function minesAction({ userId, sessionId, action }) {
  return getDb().transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, {
      forUpdate: true,
      userId,
      kind: 'casino_mines',
    });
    const state = structuredClone(session.state);
    if (action === 'cashout') {
      if (!state.revealed.length) throw new AppError('casino:errors.reveal_first');
      return closeGame(tx, session, games.minesMultiplier(state.count, state.revealed.length), {
        cashedOut: true,
      });
    }
    const cell = Number(action);
    if (!(Number.isInteger(cell) && cell >= 0 && cell < 25) || state.revealed.includes(cell))
      return { session, finished: false };
    if (state.mines.includes(cell)) return closeGame(tx, session, 0, { hit: cell });
    state.revealed.push(cell);
    const multiplier = games.minesMultiplier(state.count, state.revealed.length);
    // board cleared or max win reached → automatic cash out
    if (state.revealed.length >= 25 - state.count || multiplier >= games.MINES_MAX) {
      return closeGame(tx, { ...session, state }, multiplier, { cashedOut: true, auto: true });
    }
    const updated = await updateSession(tx, session.id, { state });
    return { session: updated, finished: false, multiplier };
  });
}

/* Higher / lower ─ guess the next card (ties lose), cash out any time (max 20×). */

export async function startHighLow({ userId, bet, operationId, guildId, channelId }) {
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'casino_highlow', userId);
    const user = await lockUser(tx, userId);
    const session = await openGame(tx, {
      user,
      game: 'highlow',
      bet,
      maxMultiplier: games.HIGHLOW_MAX,
      guildId,
      channelId,
      build: (rng) => ({
        cards: Array.from({ length: 40 }, () => games.drawCard(rng)),
        index: 0,
        multiplier: 1,
      }),
    });
    return { session, finished: false };
  });
}

export async function highLowAction({ userId, sessionId, action }) {
  if (!['higher', 'lower', 'cashout'].includes(action)) throw new ValidationError('errors:invalid_input');
  return getDb().transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, {
      forUpdate: true,
      userId,
      kind: 'casino_highlow',
    });
    const state = structuredClone(session.state);
    if (action === 'cashout') {
      if (state.index === 0) throw new AppError('casino:errors.reveal_first');
      return closeGame(tx, session, state.multiplier, { cashedOut: true });
    }
    const current = state.cards[state.index];
    const next = state.cards[state.index + 1];
    const odds = games.highLowOdds(current.rank);
    const probability = action === 'higher' ? odds.higher : odds.lower;
    if (probability <= 0) throw new AppError('casino:errors.impossible_guess');
    const correct = action === 'higher' ? next.rank > current.rank : next.rank < current.rank;
    state.index++;
    if (!correct) return closeGame(tx, { ...session, state }, 0, { lost: true });
    state.multiplier = Math.min(
      games.HIGHLOW_MAX,
      Math.floor(state.multiplier * games.highLowStep(probability) * 100) / 100,
    );
    if (state.multiplier >= games.HIGHLOW_MAX || state.index >= state.cards.length - 1) {
      return closeGame(tx, { ...session, state }, state.multiplier, { cashedOut: true, auto: true });
    }
    const updated = await updateSession(tx, session.id, { state });
    return { session: updated, finished: false };
  });
}

/* Crash ─ the curve rises until a hidden crash point; cash out before it (or set an auto cash out). */

export async function startCrash({ userId, bet, autoCashout, operationId, guildId, channelId }) {
  const auto = autoCashout
    ? Math.min(games.CRASH_MAX, Math.max(1.01, Math.floor(Number(autoCashout) * 100) / 100))
    : null;
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'casino_crash', userId);
    const user = await lockUser(tx, userId);
    const session = await openGame(tx, {
      user,
      game: 'crash',
      bet,
      maxMultiplier: games.CRASH_MAX,
      guildId,
      channelId,
      ttlMs: 3 * 60_000,
      build: (rng) => ({ crashAt: games.crashPoint(rng), startedAt: Date.now(), auto }),
    });
    // 1.00× is an instant bust
    if (session.state.crashAt <= 1) return closeGame(tx, session, 0, { crashed: true });
    return { session, finished: false };
  });
}

/** Multiplier a crash round pays when settled at `now` (0 = crashed, null = still running). */
export function crashResolution(state, now = Date.now()) {
  const current = games.crashMultiplierAt(now - state.startedAt);
  if (state.auto && state.auto <= state.crashAt && current >= state.auto)
    return { multiplier: state.auto, auto: true };
  if (current > state.crashAt) return { multiplier: 0 };
  return { multiplier: null, current };
}

/** Manual cash out at the multiplier reached at `now` (server time). */
export async function crashCashout({ userId, sessionId, now = Date.now() }) {
  return getDb().transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, {
      forUpdate: true,
      userId,
      kind: 'casino_crash',
    });
    const resolution = crashResolution(session.state, now);
    if (resolution.multiplier === 0) return closeGame(tx, session, 0, { crashed: true });
    const multiplier = resolution.multiplier ?? resolution.current;
    return closeGame(tx, session, multiplier, { cashedAt: multiplier, auto: Boolean(resolution.auto) });
  });
}

/** Settles a crash round whose curve passed the crash point or the auto cash out. */
export async function crashTick({ sessionId, now = Date.now() }) {
  return getDb().transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, { forUpdate: true, kind: 'casino_crash' });
    const resolution = crashResolution(session.state, now);
    if (resolution.multiplier === null) return { session, finished: false, current: resolution.current };
    if (resolution.multiplier === 0) return closeGame(tx, session, 0, { crashed: true });
    return closeGame(tx, session, resolution.multiplier, { cashedAt: resolution.multiplier, auto: true });
  });
}

/* ───────────────────────────── Abandoned games ───────────────────────────── */
// Walking away must never beat playing on: expired games are resolved, not refunded.

onSessionExpire('casino_blackjack', async (tx, session) => {
  const state = structuredClone(session.state);
  if (games.handValue(state.player).total <= 21) games.dealerPlay(state.dealer, state.deck);
  const outcome = games.blackjackOutcome(state.player, state.dealer);
  await closeGame(tx, { ...session, state }, outcome.multiplier, { outcome: outcome.result, expired: true });
});

onSessionExpire('casino_mines', async (tx, session) => {
  const count = session.state.revealed.length;
  await closeGame(tx, session, games.minesMultiplier(session.state.count, count), {
    expired: true,
    cashedOut: count > 0,
  });
});

onSessionExpire('casino_highlow', async (tx, session) => {
  await closeGame(tx, session, session.state.index > 0 ? session.state.multiplier : 1, { expired: true });
});

onSessionExpire('casino_crash', async (tx, session) => {
  const state = session.state;
  const auto = state.auto && state.auto <= state.crashAt ? state.auto : 0;
  await closeGame(
    tx,
    session,
    auto,
    auto ? { expired: true, cashedAt: auto, auto: true } : { expired: true, crashed: true },
  );
});

/* ───────────────────────────── Stats & bankroll ───────────────────────────── */

/** Per game totals (panel / `/casino stats`). */
export async function gameStats({ days = 7, userId, db = getDb() } = {}) {
  const since = new Date(Date.now() - days * 86_400_000);
  const where = userId
    ? and(gte(casinoRounds.createdAt, since), eq(casinoRounds.userId, String(userId)))
    : gte(casinoRounds.createdAt, since);
  const rows = await db
    .select({
      game: casinoRounds.game,
      rounds: sql`COUNT(*)::int`,
      wins: sql`COUNT(*) FILTER (WHERE ${casinoRounds.payout} > ${casinoRounds.bet})::int`,
      wagered: sql`COALESCE(SUM(${casinoRounds.bet}), 0)`,
      paid: sql`COALESCE(SUM(${casinoRounds.payout}), 0)`,
    })
    .from(casinoRounds)
    .where(where)
    .groupBy(casinoRounds.game);
  return rows
    .map((row) => {
      const wagered = BigInt(row.wagered);
      const paid = BigInt(row.paid);
      return {
        game: row.game,
        rounds: Number(row.rounds),
        wins: Number(row.wins),
        wagered,
        paid,
        rtp: wagered > 0n ? Number(paid) / Number(wagered) : 0,
      };
    })
    .sort((a, b) => b.rounds - a.rounds);
}

export async function recentRounds(executor, userId, limit = 10) {
  const db = executor ?? getDb();
  return db
    .select()
    .from(casinoRounds)
    .where(eq(casinoRounds.userId, String(userId)))
    .orderBy(desc(casinoRounds.id))
    .limit(limit);
}

export async function casinoOverview(executor) {
  const db = executor ?? getDb();
  const bankroll = await getBalance(db, sys('casino'));
  const jackpot = await getBalance(db, sys('jackpot'));
  return { bankroll, jackpot, maxWin: mulRate(bankroll, setting('casino').maxPayoutRatio) };
}

/** Daily: keeps the bankroll near its target (excess → treasury, shortage ← treasury). */
export async function balanceBankroll({ db = getDb() } = {}) {
  return db.transaction(async (tx) => {
    const supply =
      (await one(tx, sql`SELECT total_supply FROM monetary_state WHERE id = 1`))?.total_supply ?? 0;
    const target = mulRate(BigInt(supply), setting('casino').bankrollTarget);
    const bankroll = await getBalance(tx, sys('casino'));
    if (bankroll > (target * 3n) / 2n) {
      const excess = bankroll - target;
      await post(tx, [{ from: sys('casino'), to: sys('treasury'), amount: excess, type: 'casino_sweep' }]);
      return { swept: excess, bankroll: target };
    }
    if (bankroll < target / 2n) {
      const treasury = await getBalance(tx, sys('treasury'));
      const topUp = target / 2n - bankroll;
      if (treasury > topUp * 10n) {
        await post(tx, [{ from: sys('treasury'), to: sys('casino'), amount: topUp, type: 'casino_topup' }]);
        return { toppedUp: topUp, bankroll: bankroll + topUp };
      }
    }
    return { bankroll };
  });
}
