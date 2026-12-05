import { randomBytes } from 'node:crypto';
import { interactiveSessions } from '@mintora/db';
import { and, eq, gt } from 'drizzle-orm';
import { getDb } from '../db.js';
import { AppError, ValidationError } from '../errors.js';
import { claimOperation, getBalance, post, sys, wallet } from '../ledger/index.js';
import { incStat } from '../progression/stats.js';
import { onSessionExpire } from '../sessions/expiry.js';
import { createSession, requireActiveSession, updateSession } from '../sessions/index.js';
import { setting } from '../settings/index.js';
import { lockUser } from '../users/index.js';
import { mulRate } from '../util/money.js';
import { random } from '../util/random.js';
import { fairRng, sha256 } from './fair.js';
import { raceField, raceRun } from './games.js';
import { assertBet, assertCasinoUnlocked, assertPersonalLimits } from './limits.js';
import { logRound, settlementLegs } from './settle.js';

/**
 * Social games: player-vs-player duels (the house only takes a small rake)
 * and channel-wide horse races with fixed odds. Both commit to a secret seed
 * up front (its hash is shown) and reveal it afterwards, so results are
 * verifiable.
 */

const newSeed = () => randomBytes(32).toString('hex');

/* ───────────────────────────── Duels ───────────────────────────── */

export const DUEL_GAMES = Object.freeze(['coinflip', 'dice']);
const DUEL_TTL_MS = 2 * 60_000;

/** Pure duel resolution from a seed (dice re-rolls ties). */
export function resolveDuel(seed, game, challengerId, opponentId) {
  const rng = fairRng({ serverSeed: seed, clientSeed: `${challengerId}:${opponentId}`, nonce: 0 });
  if (game === 'dice') {
    let challenger = Math.floor(rng() * 100) + 1;
    let opponent = Math.floor(rng() * 100) + 1;
    while (challenger === opponent) {
      challenger = Math.floor(rng() * 100) + 1;
      opponent = Math.floor(rng() * 100) + 1;
    }
    return { rolls: { challenger, opponent }, challengerWins: challenger > opponent };
  }
  const side = rng() < 0.5 ? 'heads' : 'tails';
  return { rolls: { side }, challengerWins: side === 'heads' };
}

export async function createDuel({
  challengerId,
  opponentId,
  amount,
  game = 'coinflip',
  guildId,
  channelId,
  operationId,
}) {
  if (String(challengerId) === String(opponentId)) throw new ValidationError('errors:self_target');
  if (!DUEL_GAMES.includes(game)) throw new ValidationError('errors:invalid_input');
  if (typeof amount !== 'bigint' || amount <= 0n) throw new ValidationError('errors:invalid_amount');
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'duel', challengerId);
    const challenger = await lockUser(tx, challengerId);
    assertCasinoUnlocked(challenger);
    await assertPersonalLimits(tx, challenger, amount);
    await post(
      tx,
      [
        {
          from: wallet(challenger.id),
          to: sys('escrow'),
          amount,
          type: 'casino_bet',
          meta: { game: 'duel' },
        },
      ],
      {
        userId: challenger.id,
        guildId,
      },
    );
    const seed = newSeed();
    return createSession(tx, {
      userId: challenger.id,
      kind: 'duel',
      state: { opponent: String(opponentId), amount: amount.toString(), game, seed, seedHash: sha256(seed) },
      escrow: amount,
      ttlMs: DUEL_TTL_MS,
      guildId,
      channelId,
    });
  });
}

export async function acceptDuel({ sessionId, userId }) {
  return getDb().transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, { forUpdate: true, kind: 'duel' });
    const state = session.state;
    if (state.opponent !== String(userId)) throw new AppError('errors:not_your_session');
    const amount = BigInt(state.amount);
    // lock both players in a stable order
    const [first, second] = [session.userId, String(userId)].sort();
    const locked = { [first]: await lockUser(tx, first), [second]: await lockUser(tx, second) };
    const challenger = locked[session.userId];
    const opponent = locked[String(userId)];
    assertCasinoUnlocked(opponent);
    await assertPersonalLimits(tx, opponent, amount);
    await post(
      tx,
      [{ from: wallet(opponent.id), to: sys('escrow'), amount, type: 'casino_bet', meta: { game: 'duel' } }],
      {
        userId: opponent.id,
        guildId: session.guildId,
      },
    );
    const { rolls, challengerWins } = resolveDuel(state.seed, state.game, challenger.id, opponent.id);
    const winner = challengerWins ? challenger : opponent;
    const loser = challengerWins ? opponent : challenger;
    const pot = amount * 2n;
    const rake = mulRate(pot, setting('casino').duelRake);
    const prize = pot - rake;
    await post(
      tx,
      [
        {
          from: sys('escrow'),
          to: wallet(winner.id),
          amount: prize,
          type: 'duel_win',
          counterpartyId: loser.id,
        },
        { from: sys('escrow'), to: sys('casino'), amount: rake, type: 'duel_rake' },
      ].filter((leg) => leg.amount > 0n),
      { userId: winner.id, guildId: session.guildId },
    );
    const multiplier = Number(prize) / Number(amount);
    const xp = {
      [winner.id]: await logRound(tx, {
        user: winner,
        game: 'duel',
        bet: amount,
        payout: prize,
        multiplier,
        result: { vs: loser.id, rolls },
        guildId: session.guildId,
      }),
      [loser.id]: await logRound(tx, {
        user: loser,
        game: 'duel',
        bet: amount,
        payout: 0n,
        multiplier: 0,
        result: { vs: winner.id, rolls },
        guildId: session.guildId,
      }),
    };
    await incStat(tx, winner.id, 'duels_won', 1);
    await incStat(tx, loser.id, 'duels_lost', 1);
    const closed = await updateSession(tx, session.id, {
      status: 'settled',
      escrow: 0n,
      state: {
        ...state,
        winner: winner.id,
        loser: loser.id,
        rolls,
        prize: prize.toString(),
        rake: rake.toString(),
        revealed: true,
      },
    });
    return { session: closed, winner: winner.id, loser: loser.id, rolls, prize, rake, xp };
  });
}

/** The opponent declines or the challenger withdraws: the stake is refunded. */
export async function declineDuel({ sessionId, userId }) {
  return getDb().transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, { forUpdate: true, kind: 'duel' });
    const isOpponent = session.state.opponent === String(userId);
    if (!isOpponent && session.userId !== String(userId)) throw new AppError('errors:not_your_session');
    if (session.escrow > 0n) {
      await post(
        tx,
        [
          {
            from: sys('escrow'),
            to: wallet(session.userId),
            amount: session.escrow,
            type: 'refund',
            meta: { game: 'duel' },
          },
        ],
        {
          userId: session.userId,
        },
      );
    }
    return updateSession(tx, session.id, {
      status: 'cancelled',
      escrow: 0n,
      state: { ...session.state, cancelledBy: String(userId), declined: isOpponent },
    });
  });
}

/* ───────────────────────────── Horse races ───────────────────────────── */

export const HORSES = Object.freeze(['🐎', '🦄', '🐴', '🦓', '🐪', '🐢']);
export const RACE_BETTING_MS = 60_000;
export const RACE_MAX_BETS_PER_USER = 3;
/** All bets on one horse together may win at most this many single-payout limits. */
const RACE_EXPOSURE_FACTOR = 3n;

export async function activeRaceIn(executor, channelId) {
  const db = executor ?? getDb();
  const [row] = await db
    .select()
    .from(interactiveSessions)
    .where(
      and(
        eq(interactiveSessions.kind, 'race'),
        eq(interactiveSessions.status, 'active'),
        eq(interactiveSessions.channelId, String(channelId)),
        gt(interactiveSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Opens a race in a channel: public form ratings and odds, secret seed (hash shown). */
export async function createRace({ hostId, guildId, channelId, bettingMs = RACE_BETTING_MS }) {
  return getDb().transaction(async (tx) => {
    const host = await lockUser(tx, hostId);
    assertCasinoUnlocked(host);
    if (channelId && (await activeRaceIn(tx, channelId))) throw new AppError('casino:race.already_running');
    const seed = newSeed();
    return createSession(tx, {
      userId: host.id,
      kind: 'race',
      state: {
        field: raceField(random, HORSES.length),
        bets: [],
        startsAt: Date.now() + bettingMs,
        seed,
        seedHash: sha256(seed),
      },
      ttlMs: bettingMs + 5 * 60_000,
      guildId,
      channelId,
    });
  });
}

/** Potential winnings per horse (bet × (odds − 1)) for exposure limits and the board. */
export function raceExposure(state) {
  const exposure = HORSES.map(() => 0n);
  for (const bet of state.bets)
    exposure[bet.horse] += BigInt(Math.floor(Number(bet.amount) * (bet.odds - 1)));
  return exposure;
}

/** Total staked per horse. */
export function raceBoard(state) {
  const pools = HORSES.map(() => 0n);
  for (const bet of state.bets) pools[bet.horse] += BigInt(bet.amount);
  return {
    pools,
    total: pools.reduce((sum, pool) => sum + pool, 0n),
    bettors: new Set(state.bets.map((bet) => bet.userId)).size,
  };
}

export async function betOnRace({ sessionId, userId, horse, amount, operationId, now = Date.now() }) {
  const lane = Number(horse);
  if (!(Number.isInteger(lane) && lane >= 0 && lane < HORSES.length))
    throw new ValidationError('errors:invalid_input');
  if (typeof amount !== 'bigint' || amount <= 0n) throw new ValidationError('errors:invalid_amount');
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'race_bet', userId);
    const session = await requireActiveSession(tx, sessionId, { forUpdate: true, kind: 'race' });
    const state = session.state;
    if (now > state.startsAt || state.started) throw new AppError('casino:race.closed');
    const user = await lockUser(tx, userId);
    assertCasinoUnlocked(user);
    if (state.bets.filter((bet) => bet.userId === user.id).length >= RACE_MAX_BETS_PER_USER) {
      throw new AppError('casino:race.max_bets', { max: RACE_MAX_BETS_PER_USER });
    }
    const odds = state.field.odds[lane];
    await assertBet(tx, user, amount, odds);
    const limit =
      mulRate(await getBalance(tx, sys('casino')), setting('casino').maxPayoutRatio) * RACE_EXPOSURE_FACTOR;
    const exposure = raceExposure(state)[lane] + BigInt(Math.floor(Number(amount) * (odds - 1)));
    if (exposure > limit) throw new AppError('casino:race.horse_full');
    await post(
      tx,
      [
        {
          from: wallet(user.id),
          to: sys('escrow'),
          amount,
          type: 'casino_bet',
          meta: { game: 'race', horse: lane },
        },
      ],
      {
        userId: user.id,
        guildId: session.guildId,
      },
    );
    const bets = [...state.bets, { userId: user.id, horse: lane, amount: amount.toString(), odds }];
    return updateSession(tx, session.id, { state: { ...state, bets }, escrow: session.escrow + amount });
  });
}

/**
 * Runs the race and settles every bet. Called by the bot when betting closes;
 * the host may start early once somebody has bet.
 */
export async function runRace({ sessionId, userId = null, now = Date.now() }) {
  return getDb().transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, { forUpdate: true, kind: 'race' });
    const state = session.state;
    if (userId) {
      if (session.userId !== String(userId)) throw new AppError('errors:not_your_session');
      if (!state.bets.length) throw new AppError('casino:race.no_bets');
    } else if (now < state.startsAt - 1_000) {
      throw new AppError('casino:race.not_yet');
    }
    const { winner, frames } = raceRun(
      fairRng({ serverSeed: state.seed, clientSeed: 'race', nonce: 0 }),
      state.field.chances,
    );
    // lock all bettors in a stable order before touching balances
    const bettors = [...new Set(state.bets.map((bet) => bet.userId))].sort();
    const locked = {};
    for (const id of bettors) locked[id] = await lockUser(tx, id);
    const results = [];
    for (const bet of state.bets) {
      const amount = BigInt(bet.amount);
      const multiplier = bet.horse === winner ? bet.odds : 0;
      const payout = BigInt(Math.floor(Number(amount) * multiplier));
      const user = locked[bet.userId];
      await post(tx, settlementLegs(user.id, amount, payout, 'escrow', 'race'), {
        userId: user.id,
        guildId: session.guildId,
      });
      await logRound(tx, {
        user,
        game: 'race',
        bet: amount,
        payout,
        multiplier,
        result: { horse: bet.horse, winner },
        seeds: { serverSeedHash: state.seedHash },
        guildId: session.guildId,
      });
      if (payout > 0n) await incStat(tx, user.id, 'races_won', 1);
      results.push({ userId: user.id, horse: bet.horse, bet: amount.toString(), payout: payout.toString() });
    }
    const closed = await updateSession(tx, session.id, {
      status: 'settled',
      escrow: 0n,
      state: { ...state, started: true, winner, frames, results, revealed: true },
    });
    return { session: closed, winner, frames, results };
  });
}

// A race that never ran (bot restart) refunds every bet — the result was never revealed.
onSessionExpire('race', async (tx, session) => {
  const legs = session.state.bets.map((bet) => ({
    from: sys('escrow'),
    to: wallet(bet.userId),
    amount: BigInt(bet.amount),
    type: 'refund',
    meta: { game: 'race', session: session.id },
  }));
  if (legs.length) await post(tx, legs);
});
