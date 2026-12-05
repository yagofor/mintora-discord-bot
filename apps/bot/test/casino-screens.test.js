import { rotateSeeds } from '@mintora/core/casino/fair.js';
import { casinoLimits } from '@mintora/core/casino/limits.js';
import { buyTickets, drawLottery, lotteryOverview } from '@mintora/core/casino/lottery.js';
import { acceptDuel, createDuel, createRace, declineDuel } from '@mintora/core/casino/pvp.js';
import { replayRound, VERIFIABLE_GAMES } from '@mintora/core/casino/verify.js';
import { post, sys, wallet } from '@mintora/core/ledger/index.js';
import { getSession } from '@mintora/core/sessions/index.js';
import { getUser, updateUser } from '@mintora/core/users/index.js';
import { inspectPayload } from '@mintora/discord-ui';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  closeDb,
  createTestUser,
  dbAvailable,
  getDb,
  resetDatabase,
} from '../../../packages/core/test/helpers.js';
import casino, { __setRaceFrameMs } from '../src/commands/casino/casino.js';
import fair from '../src/commands/casino/fair.js';
import lotteryCommands from '../src/commands/casino/lottery.js';
import {
  breakConfirmView,
  duelView,
  fairView,
  limitsView,
  lotteryView,
  raceView,
  verifyView,
} from '../src/commands/casino/views.js';
import { fakeContext } from './fake-context.js';

const ok = (payload) => {
  const report = inspectPayload(payload);
  expect(report.problems).toEqual([]);
  expect(JSON.stringify(report.json)).not.toMatch(/casino:[a-z_]+\./);
  return report;
};

/** Context for a slash command with options. */
function commandCtx(user, { locale, prefix = 'casino', sub, values = {}, users = {} }) {
  const ctx = fakeContext(user, { locale, prefix, guildId: 'guild-1' });
  ctx.interaction.channelId = `chan-${Math.random().toString(36).slice(2)}`;
  ctx.interaction.options = {
    getSubcommand: () => sub ?? null,
    getSubcommandGroup: () => null,
    getString: (name) => (values[name] === undefined ? null : String(values[name])),
    getInteger: (name) => values[name] ?? null,
    getNumber: (name) => values[name] ?? null,
    getBoolean: (name) => values[name] ?? null,
    getUser: (name) => users[name] ?? null,
  };
  return ctx;
}

/** Context for a button press on a message (updates record as `update`). */
function componentCtx(user, { locale, prefix = 'casino', action, args = [], values = [], fields = {} }) {
  const ctx = fakeContext(user, { locale, prefix, guildId: 'guild-1', values, fields });
  ctx.interaction.isMessageComponent = () => true;
  ctx.interaction.createdTimestamp = Date.now();
  ctx.interaction.channelId = 'chan-components';
  ctx.parsed = { prefix, action, owner: user.id, args: args.map(String) };
  return ctx;
}

const last = (ctx) => ctx.sent.at(-1).payload;
const fund = (id, amount) =>
  getDb().transaction((tx) => post(tx, [{ from: sys('treasury'), to: wallet(id), amount, type: 'test' }]));

describe.skipIf(!dbAvailable())('casino screens', () => {
  let alice;
  let bob;
  beforeAll(async () => {
    __setRaceFrameMs(5);
    await resetDatabase();
    alice = await createTestUser();
    bob = await createTestUser();
    for (const user of [alice, bob]) {
      await updateUser(null, user.id, { level: 25, createdAt: new Date(Date.now() - 60 * 86_400_000) });
      await fund(user.id, 1_000_000n);
    }
    alice = await getUser(alice.id);
    bob = await getUser(bob.id);
  });
  afterAll(async () => closeDb());

  it.each(['en', 'tr'])('lobby, instant games and play-again (%s)', async (locale) => {
    let ctx = commandCtx(alice, { locale, sub: 'lobby' });
    await casino.run(ctx);
    ok(last(ctx));
    const plays = [
      ['coinflip', { bet: '1k', side: 'tails' }],
      ['dice', { bet: '500', chance: 25, direction: 'over' }],
      ['slots', { bet: '1k' }],
      ['roulette', { bet: '200', on: 'number', number: 7 }],
      ['roulette', { bet: '200', on: 'dozen3' }],
      ['wheel', { bet: 'half' }],
    ];
    for (const [sub, values] of plays) {
      ctx = commandCtx(alice, { locale, sub, values: sub === 'wheel' ? { bet: '300' } : values });
      await casino.run(ctx);
      const report = ok(last(ctx));
      expect(JSON.stringify(report.json)).toContain('casino:again:');
    }
    await expect(
      casino.run(commandCtx(alice, { locale, sub: 'roulette', values: { bet: '100', on: 'number' } })),
    ).rejects.toMatchObject({
      key: 'casino:roulette.number_required',
    });
    ctx = componentCtx(alice, { locale, action: 'again', args: ['dice', 400, 'u50', 'd'] });
    await casino.components.again(ctx);
    ok(last(ctx));
    expect(ctx.sent.at(-1).kind).toBe('update');
  });

  it.each(['en', 'tr'])('blackjack, mines and higher/lower screens (%s)', async (locale) => {
    let ctx = commandCtx(alice, { locale, sub: 'blackjack', values: { bet: '1k' } });
    await casino.run(ctx);
    ok(last(ctx));
    let session = await getActive(alice.id, 'casino_blackjack');
    if (session) {
      ctx = componentCtx(alice, { locale, action: 'bj', args: [session.id, 'stand'] });
      await casino.components.bj(ctx);
      ok(last(ctx));
    }

    ctx = commandCtx(alice, { locale, sub: 'mines', values: { bet: '1k', mines: 5 } });
    await casino.run(ctx);
    expect(inspectPayload(last(ctx)).problems).toEqual([]);
    session = await getActive(alice.id, 'casino_mines');
    const safe = Array.from({ length: 25 }, (_, i) => i).find((cell) => !session.state.mines.includes(cell));
    ctx = componentCtx(alice, { locale, action: 'mine', args: [session.id, safe] });
    await casino.components.mine(ctx);
    ok(last(ctx));
    ctx = componentCtx(alice, { locale, action: 'mine', args: [session.id, 'cashout'] });
    await casino.components.mine(ctx);
    const finished = ok(last(ctx));
    expect(finished.count).toBeLessThanOrEqual(40);

    ctx = commandCtx(alice, { locale, sub: 'highlow', values: { bet: '1k' } });
    await casino.run(ctx);
    ok(last(ctx));
    session = await getActive(alice.id, 'casino_highlow');
    const [first, second] = session.state.cards;
    const guess = second.rank > first.rank ? 'higher' : 'lower';
    ctx = componentCtx(alice, {
      locale,
      action: 'hl',
      args: [session.id, first.rank === second.rank ? (first.rank === 12 ? 'lower' : 'higher') : guess],
    });
    await casino.components.hl(ctx);
    ok(last(ctx));
    session = await getActive(alice.id, 'casino_highlow');
    if (session) {
      ctx = componentCtx(alice, { locale, action: 'hl', args: [session.id, 'cashout'] });
      await casino.components.hl(ctx);
      ok(last(ctx));
    }
  });

  it.each(['en', 'tr'])('crash: running and cashed-out screens (%s)', async (locale) => {
    const ctx = commandCtx(alice, { locale, sub: 'crash', values: { bet: '1k', auto: 50 } });
    await casino.run(ctx);
    ok(last(ctx));
    const session = await getActive(alice.id, 'casino_crash');
    if (session) {
      const press = componentCtx(alice, { locale, action: 'crashout', args: [session.id] });
      await casino.components.crashout(press);
      ok(last(press));
    }
  });

  it.each(['en', 'tr'])('race lobby, bet modal, animation and results (%s)', async (locale) => {
    const host = commandCtx(alice, { locale, sub: 'race' });
    await casino.run(host);
    ok(last(host));
    const race = await getActive(alice.id, 'race');
    const press = componentCtx(bob, { locale, action: 'racebet', args: [race.id, 2] });
    await casino.components.racebet(press);
    expect(press.sent.at(-1).kind).toBe('modal');
    const modal = componentCtx(bob, {
      locale,
      action: 'raceamt',
      args: [race.id, 2],
      fields: { amount: '2k' },
    });
    modal.interaction.isModalSubmit = () => true;
    modal.interaction.isFromMessage = () => true;
    await casino.modals.raceamt(modal);
    ok(modal.sent.find((entry) => entry.kind === 'update').payload);
    ok(modal.sent.at(-1).payload);
    const start = componentCtx(alice, { locale, action: 'racego', args: [race.id] });
    await casino.components.racego(start);
    for (const entry of start.sent) ok(entry.payload);
    const settled = await getSession(null, race.id);
    expect(settled.status).toBe('settled');
    ok(raceView(fakeContext(alice, { locale, prefix: 'casino' }), settled));
  });

  it.each(['en', 'tr'])('duels: challenge, result, declined (%s)', async (locale) => {
    const ctx = commandCtx(alice, {
      locale,
      sub: 'duel',
      values: { bet: '5k', game: 'dice' },
      users: { user: { id: bob.id, username: 'bob', bot: false } },
    });
    await casino.run(ctx);
    const challenge = ok(last(ctx));
    expect(last(ctx).allowedMentions.users).toEqual([bob.id]);
    expect(JSON.stringify(challenge.json)).toContain('casino:duelok:0:');
    const duel = await getActive(alice.id, 'duel');
    const accept = componentCtx(bob, { locale, action: 'duelok', args: [duel.id] });
    await casino.components.duelok(accept);
    ok(last(accept));

    const view = fakeContext(alice, { locale, prefix: 'casino' });
    const second = await createDuel({
      challengerId: alice.id,
      opponentId: bob.id,
      amount: 1_000n,
      operationId: `d-${locale}`,
    });
    ok(duelView(view, second));
    ok(duelView(view, await declineDuel({ sessionId: second.id, userId: bob.id })));
    const third = await createDuel({
      challengerId: alice.id,
      opponentId: bob.id,
      amount: 1_000n,
      game: 'coinflip',
      operationId: `d2-${locale}`,
    });
    ok(duelView(view, (await acceptDuel({ sessionId: third.id, userId: bob.id })).session));
  });

  it.each(['en', 'tr'])('limits, break confirmation and stats (%s)', async (locale) => {
    let ctx = commandCtx(bob, { locale, sub: 'limits' });
    await casino.run(ctx);
    ok(last(ctx));
    ctx = componentCtx(bob, { locale, action: 'limitq', fields: { amount: '50k' } });
    ctx.interaction.isModalSubmit = () => true;
    ctx.interaction.isFromMessage = () => true;
    await casino.modals.limitq(ctx);
    ok(ctx.sent.find((entry) => entry.kind === 'update').payload);
    ctx = componentCtx(bob, { locale, action: 'limitoff' });
    await casino.components.limitoff(ctx);
    for (const entry of ctx.sent) ok(entry.payload);
    const viewCtx = fakeContext(bob, { locale, prefix: 'casino' });
    const limits = await casinoLimits(null, await getUser(bob.id));
    expect(limits.pendingAt).not.toBeNull();
    ok(limitsView(viewCtx, limits));
    ok(breakConfirmView(viewCtx, 7));
    ctx = commandCtx(alice, { locale, sub: 'stats' });
    await casino.run(ctx);
    ok(last(ctx));
  });

  it.each(['en', 'tr'])('lottery, scratch cards and fairness tools (%s)', async (locale) => {
    const [lottery, scratch] = lotteryCommands;
    let ctx = commandCtx(alice, { locale, prefix: 'lottery' });
    await lottery.run(ctx);
    ok(last(ctx));
    ctx = componentCtx(alice, { locale, prefix: 'lottery', action: 'buy', args: [5] });
    await lottery.components.buy(ctx);
    for (const entry of ctx.sent) ok(entry.payload);
    await buyTickets({ userId: bob.id, count: 2, operationId: `lt-${locale}` });
    await drawLottery({ force: true });
    ok(lotteryView(fakeContext(alice, { locale, prefix: 'lottery' }), await lotteryOverview(alice.id)));

    for (const card of ['bronze', 'gold']) {
      ctx = commandCtx(alice, { locale, prefix: 'scratch', values: { card } });
      await scratch.run(ctx);
      const report = ok(last(ctx));
      expect(JSON.stringify(report.json)).toContain('||');
    }

    ctx = commandCtx(alice, { locale, prefix: 'fair' });
    await fair.run(ctx);
    ok(last(ctx));
    const rotated = await rotateSeeds(null, alice.id);
    const fairCtx = fakeContext(alice, { locale, prefix: 'fair' });
    ok(fairView(fairCtx, { ...rotated, serverSeedHash: rotated.serverSeedHash }));
    for (const game of VERIFIABLE_GAMES) {
      const outcome = replayRound(game, {
        serverSeed: rotated.previousServerSeed,
        clientSeed: rotated.previousClientSeed,
        nonce: 0,
      });
      ok(verifyView(fairCtx, { game, valid: true, outcome, nonce: 0, hash: rotated.previousServerSeedHash }));
    }
    ctx = componentCtx(alice, {
      locale,
      prefix: 'fair',
      action: 'verifyq',
      fields: { server: rotated.previousServerSeed, client: rotated.previousClientSeed, nonce: '0' },
    });
    ctx.interaction.fields.getStringSelectValues = () => ['dice'];
    ctx.interaction.isModalSubmit = () => true;
    await fair.modals.verifyq(ctx);
    ok(last(ctx));
    // the lobby's fairness button opens the /fair screen with /fair ids
    ctx = componentCtx(alice, { locale, action: 'fair' });
    await casino.components.fair(ctx);
    expect(JSON.stringify(inspectPayload(last(ctx)).json)).toContain('fair:rotate:');
  });

  it('a second race in the same channel is refused', async () => {
    const race = await createRace({ hostId: alice.id, channelId: 'chan-x' });
    await expect(createRace({ hostId: bob.id, channelId: 'chan-x' })).rejects.toMatchObject({
      key: 'casino:race.already_running',
    });
    expect(race.state.seedHash).toHaveLength(64);
  });
});

async function getActive(userId, kind) {
  const { findActiveSession } = await import('@mintora/core/sessions/index.js');
  return findActiveSession(null, userId, kind);
}
