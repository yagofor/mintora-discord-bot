import { companies, eventParticipants, interactiveSessions, liveEvents, worldState } from '@mintora/db';
import { and, desc, eq, lte } from 'drizzle-orm';
import {
  AUCTION_LOTS,
  BOSSES,
  EVENT_DURATION_MINUTES,
  EVENT_PRIZES,
  EVENT_TYPES,
  EVENT_WEIGHTS,
  GLOBAL_EFFECT_EVENTS,
  TRIVIA,
  WORDS,
} from '../content/live-events.js';
import { getDb } from '../db.js';
import { startEffect } from '../effects/index.js';
import { AppError, ValidationError } from '../errors.js';
import { affordable } from '../income/index.js';
import { addItem, getItem } from '../items/index.js';
import { post, sys, wallet } from '../ledger/index.js';
import { price, reward } from '../monetary/index.js';
import { incStat } from '../progression/stats.js';
import { createSession, updateSession } from '../sessions/index.js';
import { setting } from '../settings/index.js';
import { lockUser } from '../users/index.js';
import { mulRate } from '../util/money.js';
import { randInt, random, shuffle } from '../util/random.js';
import { zonedParts } from '../util/time.js';

/**
 * Live events engine. The worker decides when an event starts and when it
 * ends; the bot handles the buttons and modals. State lives in
 * `live_events.state`, per-player data in `event_participants`.
 */
const MINUTE = 60_000;
const BOSS_COOLDOWN_MS = 20_000;
const ANTI_SNIPE_MS = 60_000;
const MIN_RAISE = 0.05;

/* ───────────────────────────── pure generators ───────────────────────────── */

export function mathProblem(rng = random) {
  const a = 12 + Math.floor(rng() * 88);
  const b = 3 + Math.floor(rng() * 27);
  const c = 2 + Math.floor(rng() * 9);
  const variants = [
    { text: `${a} + ${b} × ${c}`, answer: a + b * c },
    { text: `(${a} − ${b}) × ${c}`, answer: (a - b) * c },
    { text: `${a} × ${c} − ${b}`, answer: a * c - b },
  ];
  return variants[Math.floor(rng() * variants.length)];
}

export function scramble(word, rng = random) {
  const letters = [...word];
  for (let attempt = 0; attempt < 10; attempt++) {
    const mixed = shuffle(letters, rng).join('');
    if (mixed !== word) return mixed;
  }
  return letters.reverse().join('');
}

/** Case-insensitive across keyboards: Turkish dotted/dotless i count as the same letter. */
export const normalizeWord = (value) =>
  String(value ?? '')
    .trim()
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .replace(/\s+/g, '');

function pickType(rng = random, exclude = []) {
  const pool = EVENT_TYPES.filter((type) => !exclude.includes(type));
  const total = pool.reduce((sum, type) => sum + EVENT_WEIGHTS[type], 0);
  let roll = rng() * total;
  for (const type of pool) {
    roll -= EVENT_WEIGHTS[type];
    if (roll < 0) return type;
  }
  return pool.at(-1);
}

/* ───────────────────────────── lifecycle ───────────────────────────── */

async function buildState(db, type, { locale, rng }) {
  switch (type) {
    case 'trivia': {
      const question = TRIVIA[Math.floor(rng() * TRIVIA.length)];
      return {
        question: question.key,
        order: shuffle([0, 1, 2, 3], rng),
        correct: question.correct,
        winners: [],
      };
    }
    case 'math': {
      const problem = mathProblem(rng);
      return { problem: problem.text, answer: problem.answer, winners: [] };
    }
    case 'wordhunt': {
      const words = WORDS[locale] ?? WORDS.en;
      const word = words[Math.floor(rng() * words.length)];
      return { scrambled: scramble(word, rng), word, winners: [] };
    }
    case 'chest':
      return {
        prize: Math.round(EVENT_PRIZES.chest[0] + rng() * (EVENT_PRIZES.chest[1] - EVENT_PRIZES.chest[0])),
        openedBy: null,
      };
    case 'boss': {
      const boss = BOSSES[Math.floor(rng() * BOSSES.length)];
      const hp = randInt(2_500, 4_500);
      return { boss: boss.key, emoji: boss.emoji, hp, maxHp: hp, hits: 0 };
    }
    case 'prediction': {
      const list = await db
        .select()
        .from(companies)
        .where(and(eq(companies.kind, 'stock'), eq(companies.listed, true)));
      const company = list[Math.floor(rng() * list.length)];
      if (!company) return null;
      return {
        ticker: company.ticker,
        emoji: company.emoji,
        startPrice: company.price,
        votes: { up: 0, down: 0 },
      };
    }
    case 'auction': {
      const lots = AUCTION_LOTS.filter((lot) => getItem(lot.item)?.enabled);
      const lot = lots[Math.floor(rng() * lots.length)];
      return {
        item: lot.item,
        startBid: price(lot.start).toString(),
        highest: null,
        bidder: null,
        bids: 0,
        sessionId: null,
      };
    }
    case 'effect': {
      const effect = GLOBAL_EFFECT_EVENTS[Math.floor(rng() * GLOBAL_EFFECT_EVENTS.length)];
      return { effect: effect.kind, multiplier: effect.multiplier };
    }
    default:
      throw new ValidationError('errors:invalid_input');
  }
}

/** Starts an event now. */
export async function startLiveEvent({
  type,
  guildId,
  channelId,
  locale = 'en',
  db = getDb(),
  now = new Date(),
  rng = random,
}) {
  const state = await buildState(db, type, { locale, rng });
  if (!state) throw new AppError('support:events.errors.unavailable');
  const durationMs = EVENT_DURATION_MINUTES[type] * MINUTE;
  const [event] = await db
    .insert(liveEvents)
    .values({
      type,
      guildId,
      channelId,
      state: { ...state, locale },
      status: 'running',
      startsAt: now,
      endsAt: new Date(now.getTime() + durationMs),
    })
    .returning();
  if (type === 'effect')
    await startEffect(
      {
        kind: state.effect,
        multiplier: state.multiplier,
        durationMs,
        source: 'event',
        meta: { event: event.id },
      },
      db,
    );
  if (type === 'auction') {
    const session = await createSession(db, {
      userId: 'system',
      kind: 'live_auction',
      state: { event: event.id },
      escrow: 0n,
      ttlMs: durationMs + 30 * MINUTE,
      guildId,
      channelId,
    });
    const [updated] = await db
      .update(liveEvents)
      .set({ state: { ...event.state, sessionId: session.id } })
      .where(eq(liveEvents.id, event.id))
      .returning();
    return updated;
  }
  return event;
}

export async function setEventMessage(eventId, messageId, { db = getDb() } = {}) {
  await db
    .update(liveEvents)
    .set({ messageId })
    .where(eq(liveEvents.id, Number(eventId)));
}

export async function getLiveEvent(eventId, { db = getDb() } = {}) {
  const [row] = await db
    .select()
    .from(liveEvents)
    .where(eq(liveEvents.id, Number(eventId)));
  return row ?? null;
}

export async function runningLiveEvent(guildId, { db = getDb() } = {}) {
  const [row] = await db
    .select()
    .from(liveEvents)
    .where(and(eq(liveEvents.guildId, String(guildId)), eq(liveEvents.status, 'running')))
    .orderBy(desc(liveEvents.id))
    .limit(1);
  return row ?? null;
}

export async function dueLiveEvents({ db = getDb(), now = new Date() } = {}) {
  return db
    .select()
    .from(liveEvents)
    .where(and(eq(liveEvents.status, 'running'), lte(liveEvents.endsAt, now)));
}

async function lockEvent(tx, eventId, type) {
  const [event] = await tx
    .select()
    .from(liveEvents)
    .where(eq(liveEvents.id, Number(eventId)))
    .for('update');
  if (!event || event.status !== 'running' || event.endsAt <= new Date())
    throw new AppError('support:events.errors.over');
  if (type && event.type !== type) throw new ValidationError('errors:invalid_input');
  return event;
}

async function participant(tx, eventId, userId) {
  const [row] = await tx
    .select()
    .from(eventParticipants)
    .where(and(eq(eventParticipants.eventId, Number(eventId)), eq(eventParticipants.userId, String(userId))))
    .for('update');
  return row ?? null;
}

async function saveParticipant(tx, eventId, userId, { score = 0, data = {} }) {
  await tx
    .insert(eventParticipants)
    .values({ eventId: Number(eventId), userId: String(userId), score, data })
    .onConflictDoUpdate({
      target: [eventParticipants.eventId, eventParticipants.userId],
      set: { score, data, updatedAt: new Date() },
    });
}

async function payEventReward(tx, userId, real, meta) {
  const amount = await affordable(tx, reward(real), { source: sys('events'), allowZero: true });
  if (amount > 0n)
    await post(tx, [{ from: sys('events'), to: wallet(userId), amount, type: 'event_reward', meta }], {
      userId: String(userId),
    });
  await incStat(tx, userId, 'events_won', 1);
  return amount;
}

/* ───────────────────────────── interactions ───────────────────────────── */

/** Trivia (option index as shown), math (number) and word hunt (word): one attempt per player. */
export async function answerEvent({ eventId, userId, answer, db = getDb() }) {
  return db.transaction(async (tx) => {
    const event = await lockEvent(tx, eventId);
    if (!['trivia', 'math', 'wordhunt'].includes(event.type))
      throw new ValidationError('errors:invalid_input');
    if (await participant(tx, event.id, userId)) throw new AppError('support:events.errors.answered');
    const state = structuredClone(event.state);
    let correct;
    if (event.type === 'trivia') correct = state.order[Number(answer)] === state.correct;
    else if (event.type === 'math') correct = Number(String(answer).replace(/[^\d-]/g, '')) === state.answer;
    else correct = normalizeWord(answer) === normalizeWord(state.word);
    const prizes = EVENT_PRIZES[event.type];
    let rank = null;
    let amount = 0n;
    if (correct && state.winners.length < prizes.length) {
      rank = state.winners.length + 1;
      amount = await payEventReward(tx, userId, prizes[rank - 1], {
        event: event.id,
        type: event.type,
        rank,
      });
      state.winners.push({ userId: String(userId), amount: amount.toString() });
    }
    await saveParticipant(tx, event.id, userId, {
      score: correct ? 1 : 0,
      data: { answer: String(answer).slice(0, 40) },
    });
    const finished = state.winners.length >= prizes.length;
    const [updated] = await tx
      .update(liveEvents)
      .set({ state, ...(finished ? { status: 'ended', results: { winners: state.winners } } : {}) })
      .where(eq(liveEvents.id, event.id))
      .returning();
    return { event: updated, correct, rank, amount, finished };
  });
}

/** Treasure chest: the first player to open it wins. */
export async function claimChest({ eventId, userId, db = getDb() }) {
  return db.transaction(async (tx) => {
    const event = await lockEvent(tx, eventId, 'chest');
    if (event.state.openedBy) throw new AppError('support:events.errors.taken');
    const amount = await payEventReward(tx, userId, event.state.prize, { event: event.id, type: 'chest' });
    const state = { ...event.state, openedBy: String(userId), amount: amount.toString() };
    const [updated] = await tx
      .update(liveEvents)
      .set({
        state,
        status: 'ended',
        results: { winners: [{ userId: String(userId), amount: amount.toString() }] },
      })
      .where(eq(liveEvents.id, event.id))
      .returning();
    return { event: updated, amount };
  });
}

/** Boss fight: every hit deals random damage (20 s cooldown per player). */
export async function hitBoss({ eventId, userId, now = Date.now(), db = getDb(), rng = random }) {
  return db.transaction(async (tx) => {
    const event = await lockEvent(tx, eventId, 'boss');
    const me = await participant(tx, event.id, userId);
    const last = Number(me?.data?.lastHitAt ?? 0);
    if (now - last < BOSS_COOLDOWN_MS)
      throw new AppError('support:events.errors.cooldown', { when: new Date(last + BOSS_COOLDOWN_MS) });
    const crit = rng() < 0.1;
    const damage = Math.round((40 + rng() * 80) * (crit ? 2.5 : 1));
    const state = { ...event.state, hp: Math.max(0, event.state.hp - damage), hits: event.state.hits + 1 };
    await saveParticipant(tx, event.id, userId, {
      score: Number(me?.score ?? 0) + damage,
      data: { lastHitAt: now },
    });
    const [updated] = await tx
      .update(liveEvents)
      .set({ state })
      .where(eq(liveEvents.id, event.id))
      .returning();
    return { event: updated, damage, crit, defeated: state.hp <= 0 };
  });
}

/** Stock prediction: one vote (up / down) per player. */
export async function votePrediction({ eventId, userId, side, db = getDb() }) {
  if (!['up', 'down'].includes(side)) throw new ValidationError('errors:invalid_input');
  return db.transaction(async (tx) => {
    const event = await lockEvent(tx, eventId, 'prediction');
    if (await participant(tx, event.id, userId)) throw new AppError('support:events.errors.answered');
    await saveParticipant(tx, event.id, userId, { data: { side } });
    const state = {
      ...event.state,
      votes: { ...event.state.votes, [side]: (event.state.votes[side] ?? 0) + 1 },
    };
    const [updated] = await tx
      .update(liveEvents)
      .set({ state })
      .where(eq(liveEvents.id, event.id))
      .returning();
    return { event: updated };
  });
}

/** Live auction bid: held in escrow, the previous bidder is refunded; late bids extend the auction. */
export async function bidAuction({ eventId, userId, amount, now = Date.now(), db = getDb() }) {
  if (typeof amount !== 'bigint' || amount <= 0n) throw new ValidationError('errors:invalid_amount');
  return db.transaction(async (tx) => {
    const event = await lockEvent(tx, eventId, 'auction');
    const state = structuredClone(event.state);
    const highest = state.highest ? BigInt(state.highest) : null;
    const minimum = highest ? highest + mulRate(highest, MIN_RAISE) : BigInt(state.startBid);
    if (amount < minimum) throw new AppError('support:events.errors.bid_low', { min: minimum });
    if (state.bidder === String(userId)) throw new AppError('support:events.errors.already_highest');
    await lockUser(tx, userId);
    const legs = [
      { from: wallet(userId), to: sys('escrow'), amount, type: 'auction_bid', meta: { event: event.id } },
    ];
    if (highest && state.bidder)
      legs.push({
        from: sys('escrow'),
        to: wallet(state.bidder),
        amount: highest,
        type: 'auction_refund',
        meta: { event: event.id },
      });
    await post(tx, legs, { userId: String(userId) });
    await updateSession(tx, state.sessionId, {
      escrow: amount,
      state: { event: event.id, bidder: String(userId) },
    });
    await tx
      .update(interactiveSessions)
      .set({ userId: String(userId) })
      .where(eq(interactiveSessions.id, state.sessionId));
    state.highest = amount.toString();
    state.bidder = String(userId);
    state.bids += 1;
    let endsAt = event.endsAt;
    const extended = endsAt.getTime() - now < ANTI_SNIPE_MS;
    if (extended) endsAt = new Date(now + ANTI_SNIPE_MS);
    const [updated] = await tx
      .update(liveEvents)
      .set({ state, endsAt })
      .where(eq(liveEvents.id, event.id))
      .returning();
    await saveParticipant(tx, event.id, userId, { score: Number(amount), data: { bid: amount.toString() } });
    return { event: updated, extended, minimumNext: amount + mulRate(amount, MIN_RAISE) };
  });
}

/* ───────────────────────────── settlement ───────────────────────────── */

async function settleBoss(tx, event) {
  const rows = await tx.select().from(eventParticipants).where(eq(eventParticipants.eventId, event.id));
  const total = rows.reduce((sum, row) => sum + Number(row.score), 0);
  const defeated = event.state.hp <= 0;
  const pool = defeated ? EVENT_PRIZES.boss : EVENT_PRIZES.boss * 0.1;
  const winners = [];
  for (const row of rows.sort((a, b) => Number(b.score) - Number(a.score))) {
    const share = total > 0 ? (pool * Number(row.score)) / total : 0;
    if (share < 1) continue;
    const amount = await payEventReward(tx, row.userId, share, { event: event.id, type: 'boss' });
    winners.push({ userId: row.userId, damage: Number(row.score), amount: amount.toString() });
  }
  return { defeated, winners };
}

async function settlePrediction(tx, event) {
  const [company] = await tx.select().from(companies).where(eq(companies.ticker, event.state.ticker));
  const endPrice = company?.price ?? event.state.startPrice;
  const outcome =
    endPrice > event.state.startPrice ? 'up' : endPrice < event.state.startPrice ? 'down' : 'flat';
  const rows = await tx.select().from(eventParticipants).where(eq(eventParticipants.eventId, event.id));
  const right = rows.filter((row) => row.data?.side === outcome);
  const winners = [];
  for (const row of right) {
    const amount = await payEventReward(tx, row.userId, EVENT_PRIZES.prediction / right.length, {
      event: event.id,
      type: 'prediction',
    });
    winners.push({ userId: row.userId, amount: amount.toString() });
  }
  return { endPrice, outcome, winners };
}

async function settleAuction(tx, event) {
  const state = event.state;
  if (!state.bidder) {
    await updateSession(tx, state.sessionId, { status: 'cancelled', escrow: 0n });
    return { winners: [] };
  }
  const amount = BigInt(state.highest);
  const burned = mulRate(amount, setting('taxes').burnShare);
  await post(
    tx,
    [
      {
        from: sys('escrow'),
        to: sys('treasury'),
        amount,
        type: 'auction_payment',
        meta: { event: event.id },
      },
      { from: sys('treasury'), to: null, amount: burned, type: 'burn_auction', meta: { event: event.id } },
    ].filter((leg) => leg.amount > 0n),
    { userId: state.bidder },
  );
  await addItem(tx, state.bidder, state.item, 1);
  await updateSession(tx, state.sessionId, { status: 'settled', escrow: 0n });
  await incStat(tx, state.bidder, 'events_won', 1);
  return { winners: [{ userId: state.bidder, amount: amount.toString(), item: state.item }] };
}

/** Ends a running event and pays whatever is still owed. */
export async function endLiveEvent({ eventId, db = getDb() }) {
  return db.transaction(async (tx) => {
    const [event] = await tx
      .select()
      .from(liveEvents)
      .where(eq(liveEvents.id, Number(eventId)))
      .for('update');
    if (!event) throw new AppError('support:events.errors.over');
    if (event.status !== 'running') return { event, results: event.results ?? {} };
    let results;
    switch (event.type) {
      case 'boss':
        results = await settleBoss(tx, event);
        break;
      case 'prediction':
        results = await settlePrediction(tx, event);
        break;
      case 'auction':
        results = await settleAuction(tx, event);
        break;
      default:
        results = {
          winners: event.state.winners ?? (event.state.openedBy ? [{ userId: event.state.openedBy }] : []),
        };
    }
    const [ended] = await tx
      .update(liveEvents)
      .set({ status: 'ended', results })
      .where(eq(liveEvents.id, event.id))
      .returning();
    return { event: ended, results };
  });
}

/* ───────────────────────────── scheduling ───────────────────────────── */

const NEXT_KEY = 'support:next_event';

/**
 * Should an automatic event start now? Events run inside the configured
 * active hours, one at a time, with a random gap between them.
 */
export async function planLiveEvent({ guildId, db = getDb(), now = new Date(), rng = random } = {}) {
  const cfg = setting('support');
  if (!cfg.autoEvents || !guildId) return null;
  const { hour } = zonedParts(now);
  const [start, end] = cfg.activeHours ?? [11, 24];
  if (hour < start || hour >= end) return null;
  if (await runningLiveEvent(guildId, { db })) return null;
  const [row] = await db.select().from(worldState).where(eq(worldState.key, NEXT_KEY));
  const nextAt = row?.value?.at ? new Date(row.value.at) : null;
  const [minGap, maxGap] = cfg.eventIntervalMinutes ?? [90, 180];
  if (!nextAt) {
    const first = new Date(now.getTime() + randInt(10, 40) * MINUTE);
    await db
      .insert(worldState)
      .values({ key: NEXT_KEY, value: { at: first.toISOString() } })
      .onConflictDoUpdate({ target: worldState.key, set: { value: { at: first.toISOString() } } });
    return null;
  }
  if (nextAt > now) return null;
  const following = new Date(now.getTime() + (minGap + rng() * (maxGap - minGap)) * MINUTE);
  const type = pickType(rng, row?.value?.last ? [row.value.last] : []);
  await db
    .update(worldState)
    .set({ value: { at: following.toISOString(), last: type }, updatedAt: now })
    .where(eq(worldState.key, NEXT_KEY));
  return { type };
}
