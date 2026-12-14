import { AppError, createLogger, guilds, isAppError, sessions, users, ValidationError } from '@mintora/core';
import { ROULETTE_BETS } from '@mintora/core/casino/games.js';
import {
  blackjackAction,
  casinoLimits,
  casinoOverview,
  crashCashout,
  crashTick,
  gameStats,
  highLowAction,
  minesAction,
  playInstant,
  setCasinoLimits,
  startBlackjack,
  startCrash,
  startHighLow,
  startMines,
} from '@mintora/core/casino/index.js';
import {
  acceptDuel,
  betOnRace,
  createDuel,
  createRace,
  declineDuel,
  runRace,
} from '@mintora/core/casino/pvp.js';
import { alert, view } from '@mintora/discord-ui';
import { defineCommand, o } from '../../framework/define.js';
import { casinoAvailable } from '../../lib/amounts.js';
import { amountModal, balances, parseAmountInput } from '../../lib/ui.js';
import {
  blackjackView,
  breakConfirmView,
  crashView,
  decodeParams,
  duelView,
  highLowView,
  instantView,
  limitsView,
  lobbyView,
  minesView,
  raceView,
  statsView,
} from './views.js';

const log = createLogger('casino');
const CRASH_TICK_MS = 1_400;
let raceFrameMs = 1_300;

/** Test hook: speeds up the race animation. */
export function __setRaceFrameMs(ms) {
  raceFrameMs = ms;
}

/* ───────────────────────────── helpers ───────────────────────────── */

/** "all" / "half" / "25%" resolve against the largest bet allowed, not the whole wallet. */
async function parseBet(ctx, input) {
  return parseAmountInput(input, await casinoAvailable(ctx.userId));
}

const send = (ctx, payload, update) => (update ? ctx.update(payload) : ctx.reply(payload));

async function playInstantGame(ctx, game, bet, params, { update = false } = {}) {
  const outcome = await playInstant({
    userId: ctx.userId,
    game,
    bet,
    params,
    operationId: ctx.interaction.id,
    guildId: ctx.guildId,
  });
  return send(ctx, instantView(ctx, { ...outcome, params }), update);
}

/** Starting a game while one is open shows the open one instead of an error. */
async function startOrResume(ctx, kind, start) {
  try {
    return await start();
  } catch (error) {
    if (!isAppError(error) || error.key !== 'casino:errors.already_playing') throw error;
    const session = await sessions.findActiveSession(null, ctx.userId, kind);
    if (!session) throw error;
    return { session, finished: false, resumed: true };
  }
}

async function blackjackPayload(ctx, session) {
  const { wallet } = await balances(ctx.userId);
  return blackjackView(ctx, session, { canDouble: wallet >= BigInt(session.state.bet) });
}

async function beginBlackjack(ctx, bet, { update = false } = {}) {
  const result = await startOrResume(ctx, 'casino_blackjack', () =>
    startBlackjack({
      userId: ctx.userId,
      bet,
      operationId: ctx.interaction.id,
      guildId: ctx.guildId,
      channelId: ctx.interaction.channelId,
    }),
  );
  return send(ctx, await blackjackPayload(ctx, result.session), update);
}

async function beginMines(ctx, bet, mines, { update = false } = {}) {
  const result = await startOrResume(ctx, 'casino_mines', () =>
    startMines({
      userId: ctx.userId,
      bet,
      mines,
      operationId: ctx.interaction.id,
      guildId: ctx.guildId,
      channelId: ctx.interaction.channelId,
    }),
  );
  return send(ctx, minesView(ctx, result.session), update);
}

async function beginHighLow(ctx, bet, { update = false } = {}) {
  const result = await startOrResume(ctx, 'casino_highlow', () =>
    startHighLow({
      userId: ctx.userId,
      bet,
      operationId: ctx.interaction.id,
      guildId: ctx.guildId,
      channelId: ctx.interaction.channelId,
    }),
  );
  return send(ctx, highLowView(ctx, result.session), update);
}

/* Crash: the message is edited every ~1.4 s by this shard until the round ends. */
const crashLoops = new Map();

function stopCrash(sessionId) {
  const loop = crashLoops.get(sessionId);
  if (loop) {
    loop.stopped = true;
    clearTimeout(loop.timer);
    crashLoops.delete(sessionId);
  }
}

function scheduleCrash(ctx, sessionId) {
  if (crashLoops.has(sessionId)) return;
  const loop = { stopped: false, timer: null };
  const tick = async () => {
    try {
      const step = await crashTick({ sessionId });
      // a manual cash out may have happened meanwhile: never overwrite its result
      if (loop.stopped) return;
      if (step.finished) {
        crashLoops.delete(sessionId);
        await ctx.interaction.editReply(crashView(ctx, step.session));
        return;
      }
      await ctx.interaction.editReply(crashView(ctx, step.session, step.current));
      if (!loop.stopped) loop.timer = setTimeout(tick, CRASH_TICK_MS).unref();
    } catch (error) {
      // the round was settled elsewhere (session no longer active) or the message is gone
      crashLoops.delete(sessionId);
      if (!isAppError(error)) log.debug({ err: error }, 'crash loop stopped');
    }
  };
  loop.timer = setTimeout(tick, CRASH_TICK_MS).unref();
  crashLoops.set(sessionId, loop);
}

async function beginCrash(ctx, bet, auto, { update = false } = {}) {
  const result = await startOrResume(ctx, 'casino_crash', () =>
    startCrash({
      userId: ctx.userId,
      bet,
      autoCashout: auto || null,
      operationId: ctx.interaction.id,
      guildId: ctx.guildId,
      channelId: ctx.interaction.channelId,
    }),
  );
  await send(ctx, crashView(ctx, result.session), update);
  if (!result.finished) scheduleCrash(ctx, result.session.id);
  return null;
}

/* Races: betting window, then an animated run edited frame by frame. */
const raceTimers = new Map();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref());

async function animateRace(ctx, result, { update = false } = {}) {
  const frames = result.frames;
  for (let i = 0; i < frames.length; i++) {
    const payload = raceView(ctx, result.session, { frame: frames[i] });
    if (i === 0 && update) await ctx.update(payload);
    else await ctx.interaction.editReply(payload);
    await sleep(raceFrameMs);
  }
  await ctx.interaction.editReply(raceView(ctx, result.session));
}

function scheduleRace(ctx, session) {
  const delay = Math.max(1_000, session.state.startsAt - Date.now());
  const timer = setTimeout(async () => {
    raceTimers.delete(session.id);
    try {
      const result = await runRace({ sessionId: session.id });
      await animateRace(ctx, result);
    } catch (error) {
      if (!isAppError(error)) log.warn({ err: error, session: session.id }, 'race run failed');
    }
  }, delay).unref();
  raceTimers.set(session.id, timer);
}

/* ───────────────────────────── command ───────────────────────────── */

export default defineCommand({
  name: 'casino',
  module: 'casino',
  options: [
    o.sub('lobby'),
    o.sub('coinflip', [
      o.amount('bet', { amountSource: 'casino' }),
      o.string('side', { required: true, choices: ['heads', 'tails'] }),
    ]),
    o.sub('dice', [
      o.amount('bet', { amountSource: 'casino' }),
      o.int('chance', { min: 2, max: 95 }),
      o.string('direction', { choices: ['under', 'over'] }),
    ]),
    o.sub('slots', [o.amount('bet', { amountSource: 'casino' })]),
    o.sub('roulette', [
      o.amount('bet', { amountSource: 'casino' }),
      o.string('on', { required: true, choices: [...ROULETTE_BETS] }),
      o.int('number', { min: 0, max: 36 }),
    ]),
    o.sub('wheel', [o.amount('bet', { amountSource: 'casino' })]),
    o.sub('blackjack', [o.amount('bet', { amountSource: 'casino' })]),
    o.sub('mines', [o.amount('bet', { amountSource: 'casino' }), o.int('mines', { min: 1, max: 20 })]),
    o.sub('highlow', [o.amount('bet', { amountSource: 'casino' })]),
    o.sub('crash', [o.amount('bet', { amountSource: 'casino' }), o.number('auto', { min: 1.01, max: 100 })]),
    o.sub('race'),
    o.sub('duel', [
      o.user('user', { required: true }),
      o.amount('bet', { amountSource: 'casino' }),
      o.string('game', { choices: ['coinflip', 'dice'] }),
    ]),
    o.sub('limits'),
    o.sub('stats'),
  ],
  async run(ctx) {
    const sub = ctx.sub();
    switch (sub) {
      case 'coinflip':
        return playInstantGame(ctx, 'coinflip', await parseBet(ctx, ctx.str('bet', true)), {
          side: ctx.str('side', true),
        });
      case 'dice':
        return playInstantGame(ctx, 'dice', await parseBet(ctx, ctx.str('bet', true)), {
          target: ctx.int('chance') ?? 50,
          direction: ctx.str('direction') ?? 'under',
        });
      case 'slots':
      case 'wheel':
        return playInstantGame(ctx, sub, await parseBet(ctx, ctx.str('bet', true)), {});
      case 'roulette': {
        const on = ctx.str('on', true);
        const number = ctx.int('number');
        if (on === 'number' && number === null) throw new ValidationError('casino:roulette.number_required');
        return playInstantGame(
          ctx,
          'roulette',
          await parseBet(ctx, ctx.str('bet', true)),
          on === 'number' ? { bet: on, number } : { bet: on },
        );
      }
      case 'blackjack':
        return beginBlackjack(ctx, await parseBet(ctx, ctx.str('bet', true)));
      case 'mines':
        return beginMines(ctx, await parseBet(ctx, ctx.str('bet', true)), ctx.int('mines') ?? 3);
      case 'highlow':
        return beginHighLow(ctx, await parseBet(ctx, ctx.str('bet', true)));
      case 'crash':
        return beginCrash(ctx, await parseBet(ctx, ctx.str('bet', true)), ctx.num('auto'));
      case 'race': {
        if (!ctx.guildId) throw new AppError('common:guild_only');
        if (guilds.isModuleDisabled(ctx.guildConfig, 'pvp'))
          throw new AppError('common:module_disabled_guild');
        const session = await createRace({
          hostId: ctx.userId,
          guildId: ctx.guildId,
          channelId: ctx.interaction.channelId,
        });
        await ctx.reply(raceView(ctx, session));
        scheduleRace(ctx, session);
        return null;
      }
      case 'duel': {
        if (!ctx.guildId) throw new AppError('common:guild_only');
        if (guilds.isModuleDisabled(ctx.guildConfig, 'pvp'))
          throw new AppError('common:module_disabled_guild');
        const target = ctx.userOption('user', true);
        if (target.bot) throw new ValidationError('errors:bot_target');
        await users.ensureUser(target);
        const session = await createDuel({
          challengerId: ctx.userId,
          opponentId: target.id,
          amount: await parseBet(ctx, ctx.str('bet', true)),
          game: ctx.str('game') ?? 'coinflip',
          guildId: ctx.guildId,
          channelId: ctx.interaction.channelId,
          operationId: ctx.interaction.id,
        });
        return ctx.reply(duelView(ctx, session));
      }
      case 'limits':
        return ctx.reply(limitsView(ctx, await casinoLimits(null, ctx.user)));
      case 'stats':
        return ctx.reply(
          statsView(ctx, {
            stats: await gameStats({ days: 30, userId: ctx.userId }),
            overview: await casinoOverview(),
            days: 30,
          }),
        );
      default:
        return ctx.reply(lobbyView(ctx, await casinoOverview()));
    }
  },
  components: {
    /* lobby shortcuts */
    async limits(ctx) {
      const payload = limitsView(ctx, await casinoLimits(null, await users.getUser(ctx.userId)));
      return ctx.interaction.message?.flags?.has?.(64) ? ctx.update(payload) : ctx.reply(payload);
    },
    async stats(ctx) {
      return ctx.reply(
        statsView(ctx, {
          stats: await gameStats({ days: 30, userId: ctx.userId }),
          overview: await casinoOverview(),
          days: 30,
        }),
      );
    },
    async fair(ctx) {
      const { fairPayload } = await import('./fair.js');
      return ctx.reply(await fairPayload(ctx));
    },

    /* instant games: play again with the same (or halved / doubled) stake */
    async again(ctx) {
      const [game, rawBet, rawParams] = ctx.args;
      return playInstantGame(ctx, game, BigInt(rawBet), decodeParams(game, rawParams), { update: true });
    },

    /* blackjack */
    async bj(ctx) {
      const [sessionId, action] = ctx.args;
      const result = await blackjackAction({ userId: ctx.userId, sessionId, action });
      return ctx.update(await blackjackPayload(ctx, result.session));
    },
    async bjnew(ctx) {
      return beginBlackjack(ctx, BigInt(ctx.args[0]), { update: true });
    },

    /* mines */
    async mine(ctx) {
      const [sessionId, action] = ctx.args;
      const result = await minesAction({ userId: ctx.userId, sessionId, action });
      return ctx.update(minesView(ctx, result.session));
    },
    async minesnew(ctx) {
      const [bet, count] = ctx.args;
      return beginMines(ctx, BigInt(bet), Number(count), { update: true });
    },

    /* higher / lower */
    async hl(ctx) {
      const [sessionId, action] = ctx.args;
      const result = await highLowAction({ userId: ctx.userId, sessionId, action });
      return ctx.update(highLowView(ctx, result.session));
    },
    async hlnew(ctx) {
      return beginHighLow(ctx, BigInt(ctx.args[0]), { update: true });
    },

    /* crash */
    async crashout(ctx) {
      const [sessionId] = ctx.args;
      stopCrash(sessionId);
      const result = await crashCashout({
        userId: ctx.userId,
        sessionId,
        now: ctx.interaction.createdTimestamp ?? Date.now(),
      });
      return ctx.update(crashView(ctx, result.session));
    },
    async crashnew(ctx) {
      const [bet, auto] = ctx.args;
      return beginCrash(ctx, BigInt(bet), Number(auto) || null, { update: true });
    },

    /* race (public buttons) */
    async racebet(ctx) {
      const [sessionId, horse] = ctx.args;
      return ctx.showModal(
        amountModal(ctx, {
          id: ctx.id('raceamt', sessionId, horse),
          title: ctx.t('casino:race.bet_title', { horse: Number(horse) + 1 }),
          label: ctx.t('casino:result.bet'),
        }),
      );
    },
    async racego(ctx) {
      const [sessionId] = ctx.args;
      const pending = raceTimers.get(sessionId);
      const result = await runRace({ sessionId, userId: ctx.userId });
      if (pending) {
        clearTimeout(pending);
        raceTimers.delete(sessionId);
      }
      return animateRace(ctx, result, { update: true });
    },

    /* duel (public buttons; the service checks who may press) */
    async duelok(ctx) {
      const result = await acceptDuel({ sessionId: ctx.args[0], userId: ctx.userId });
      return ctx.update(duelView(ctx, result.session));
    },
    async duelno(ctx) {
      const session = await declineDuel({ sessionId: ctx.args[0], userId: ctx.userId });
      return ctx.update(duelView(ctx, session));
    },

    /* responsible gaming */
    async limitset(ctx) {
      return ctx.showModal(
        amountModal(ctx, {
          id: ctx.id('limitq'),
          title: ctx.t('casino:limits.set'),
          label: ctx.t('casino:limits.modal_label'),
        }),
      );
    },
    async limitoff(ctx) {
      const result = await setCasinoLimits({ userId: ctx.userId, dailyLossLimit: null });
      await ctx.update(limitsView(ctx, result.limits));
      return ctx.followUp(
        view(
          alert(
            'info',
            ctx.t(result.applied ? 'casino:limits.removed' : 'casino:limits.cooling_off', {
              when: ctx.f.rel(result.pendingAt ?? new Date()),
            }),
          ),
          { ephemeral: true },
        ),
      );
    },
    async break(ctx) {
      return ctx.update(breakConfirmView(ctx, Number(ctx.values[0])));
    },
    async breakok(ctx) {
      const result = await setCasinoLimits({ userId: ctx.userId, excludeDays: Number(ctx.args[0]) });
      return ctx.update(limitsView(ctx, result.limits));
    },
  },
  modals: {
    async raceamt(ctx) {
      const [sessionId, horse] = ctx.args;
      const amount = await parseBet(ctx, ctx.field('amount'));
      const session = await betOnRace({
        sessionId,
        userId: ctx.userId,
        horse: Number(horse),
        amount,
        operationId: ctx.interaction.id,
      });
      await ctx.update(raceView(ctx, session));
      return ctx.followUp(
        view(
          alert(
            'success',
            ctx.t('casino:race.bet_placed', {
              amount: ctx.f.money(amount),
              horse: Number(horse) + 1,
              odds: session.state.field.odds[Number(horse)],
            }),
          ),
          {
            ephemeral: true,
          },
        ),
      );
    },
    async limitq(ctx) {
      const amount = parseAmountInput(ctx.field('amount'), 0n);
      const result = await setCasinoLimits({ userId: ctx.userId, dailyLossLimit: amount });
      await ctx.update(limitsView(ctx, result.limits));
      return ctx.followUp(
        view(
          alert(
            result.applied ? 'success' : 'info',
            ctx.t(result.applied ? 'casino:limits.saved' : 'casino:limits.cooling_off', {
              when: ctx.f.rel(result.pendingAt ?? new Date()),
            }),
          ),
          {
            ephemeral: true,
          },
        ),
      );
    },
  },
});
