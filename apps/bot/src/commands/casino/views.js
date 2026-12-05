import { setting } from '@mintora/core';
import {
  CARD_RANKS,
  HOUSE,
  handValue,
  highLowOdds,
  highLowStep,
  minesMultiplier,
  RACE_EDGE,
  WHEEL,
} from '@mintora/core/casino/games.js';
import { HORSES, raceBoard } from '@mintora/core/casino/pvp.js';
import { alert, button, card, cid, customEmoji, select, view } from '@mintora/discord-ui';
import { economyFooter, progressLines } from '../../lib/ui.js';

/* ───────────────────────────── helpers ───────────────────────────── */

const SUITS = ['♠', '♥', '♦', '♣'];
const SUIT_KEYS = ['s', 'h', 'd', 'c'];
/** A playing card: the custom card emoji when uploaded, otherwise `A♠` text. */
export const cardText = (c) =>
  customEmoji(`card_${CARD_RANKS[c.rank]}_${SUIT_KEYS[c.suit]}`) ??
  `\`${CARD_RANKS[c.rank]}${SUITS[c.suit]}\``;
export const cardBack = () => customEmoji('card_back') ?? '`🂠`';
export const handText = (hand) => hand.map(cardText).join(' ');
const ROULETTE_ICON = { red: '🟥', black: '⬛', green: '🟩' };
const mult = (value) => `×${Number(value).toFixed(2).replace(/\.00$/, '')}`;

export const GAME_ICONS = Object.freeze({
  coinflip: '🪙',
  dice: '🎲',
  slots: '🎰',
  roulette: '🎡',
  wheel: '🎯',
  scratch: '🎟️',
  blackjack: '🃏',
  mines: '💣',
  highlow: '🔼',
  crash: '🚀',
  race: '🏇',
  duel: '⚔️',
  lottery: '🎫',
});

/** Footer: economy weather + fairness reference of the round. */
function fairFooter(ctx, seeds) {
  if (!seeds?.serverSeedHash) return economyFooter(ctx);
  const nonce = seeds.nonce ?? null;
  return economyFooter(ctx, `🔐 ${seeds.serverSeedHash.slice(0, 8)}${nonce !== null ? ` · #${nonce}` : ''}`);
}

function outcomeHeading(ctx, bet, payout) {
  const { t, f } = ctx;
  const net = payout - bet;
  if (net > 0n) return { accent: 'success', title: t('casino:result.won', { amount: f.money(net) }) };
  if (net === 0n) return { accent: 'neutral', title: t('casino:result.push') };
  return { accent: 'danger', title: t('casino:result.lost', { amount: f.money(-net) }) };
}

function resultLines(ctx, { bet, payout, multiplier }) {
  const { t, f } = ctx;
  return `${t('casino:result.bet')} ${f.money(bet)} · ${t('casino:result.payout')} ${f.money(payout)}${multiplier ? ` · ${mult(multiplier)}` : ''}`;
}

/** Encodes game params for "play again" buttons (kept short for the 100-char id limit). */
export function encodeParams(game, params = {}) {
  switch (game) {
    case 'coinflip':
      return params.side ?? 'heads';
    case 'dice':
      return `${params.direction === 'over' ? 'o' : 'u'}${params.target ?? 50}`;
    case 'roulette':
      return params.bet === 'number' ? `n${params.number}` : params.bet;
    default:
      return '-';
  }
}

export function decodeParams(game, raw = '-') {
  switch (game) {
    case 'coinflip':
      return { side: raw === 'tails' ? 'tails' : 'heads' };
    case 'dice':
      return { direction: raw.startsWith('o') ? 'over' : 'under', target: Number(raw.slice(1)) || 50 };
    case 'roulette':
      return raw.startsWith('n') ? { bet: 'number', number: Number(raw.slice(1)) } : { bet: raw };
    default:
      return {};
  }
}

function againRow(ctx, game, bet, params) {
  const { t, f } = ctx;
  const encoded = encodeParams(game, params);
  const half = bet / 2n > 0n ? bet / 2n : bet;
  const row = [
    button({
      id: ctx.id('again', game, bet, encoded),
      label: t('casino:again', { bet: f.money(bet) }),
      emoji: '🔁',
      style: 'primary',
    }),
    button({ id: ctx.id('again', game, half, encoded, 'h'), label: '½', disabled: half === bet }),
    button({ id: ctx.id('again', game, bet * 2n, encoded, 'd'), label: '2×' }),
  ];
  if (game === 'coinflip') {
    const other = params.side === 'tails' ? 'heads' : 'tails';
    row.push(
      button({
        id: ctx.id('again', game, bet, other, 's'),
        label: t(`casino:coinflip.${other}`),
        emoji: '🔄',
      }),
    );
  }
  return row;
}

/* ───────────────────────────── lobby ───────────────────────────── */

const LOBBY = [
  ['coinflip', '×1.96', 1 - HOUSE.coinflip],
  ['dice', '×49', 1 - HOUSE.dice],
  ['slots', '×2500', 0.95],
  ['roulette', '×36', 36 / 37],
  ['wheel', '×10', 0.96],
  ['blackjack', '3:2', 0.99],
  ['mines', '×50', 1 - HOUSE.mines],
  ['highlow', '×20', 1 - HOUSE.highlow],
  ['crash', '×100', 1 - HOUSE.crash],
  ['race', '×30', 1 - RACE_EDGE],
];

export function lobbyView(ctx, overview) {
  const { t, f } = ctx;
  const lines = LOBBY.map(
    ([game, max, rtp]) =>
      `${GAME_ICONS[game]} **${t(`casino:games.${game}`)}** · ${t('casino:lobby.up_to', { max })} · RTP ${f.pct(rtp, true)}\n-# ${t(`casino:lobby.desc.${game}`)}`,
  );
  return view(
    card({
      accent: 'casino',
      icon: '🎰',
      title: t('casino:lobby.title', { bot: ctx.brand.botName }),
      subtitle: t('casino:lobby.subtitle'),
      body: [
        lines.join('\n'),
        `⚔️ **${t('casino:games.duel')}** · ${t('casino:lobby.desc.duel')}\n🎫 **${t('casino:games.lottery')}** · ${t('casino:lobby.desc.lottery')}`,
        '---',
        `💎 ${t('casino:jackpot')} **${f.money(overview.jackpot)}** · 🏦 ${t('casino:bankroll')} ${f.money(overview.bankroll, { compact: 'auto' })}`,
        `-# ${t('casino:lobby.hint')}`,
      ],
      rows: [
        [
          button({ id: ctx.id('limits'), label: t('casino:limits.title'), emoji: '🛡️' }),
          button({ id: ctx.id('stats'), label: t('casino:stats.title'), emoji: '📊' }),
          button({ id: ctx.id('fair'), label: t('casino:fair.title'), emoji: '🔐' }),
        ],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

/* ───────────────────────────── instant games ───────────────────────────── */

function instantBody(ctx, outcome) {
  const { t, f } = ctx;
  const { game, result } = outcome;
  switch (game) {
    case 'coinflip':
      return [
        `# ${result.result === 'heads' ? '🪙' : '🌕'} ${t(`casino:coinflip.${result.result}`)}`,
        t('casino:coinflip.picked', { side: t(`casino:coinflip.${outcome.params.side}`) }),
      ];
    case 'dice': {
      const filled = Math.round(result.target / 10);
      const bar =
        result.direction === 'over'
          ? `${'🟥'.repeat(10 - filled)}${'🟩'.repeat(filled)}`
          : `${'🟩'.repeat(filled)}${'🟥'.repeat(10 - filled)}`;
      return [
        `# 🎲 ${f.fixed(result.roll)}`,
        bar,
        t(`casino:dice.target_${result.direction}`, {
          value: f.fixed(result.direction === 'over' ? 100 - result.target : result.target),
          chance: f.pct(result.target / 100, true),
          multiplier: mult(result.payoutMultiplier),
        }),
      ];
    }
    case 'slots':
      return [
        [
          `　${result.above.join('　')}`,
          `▶ ${result.reels.join('　')} ◀`,
          `　${result.below.join('　')}`,
        ].join('\n'),
        result.jackpot
          ? `💎 **${t('casino:slots.jackpot_won', { amount: f.money(outcome.jackpot) })}**`
          : null,
      ];
    case 'roulette':
      return [
        `# ${ROULETTE_ICON[result.color]} ${result.number}`,
        t('casino:roulette.your_bet', {
          bet:
            outcome.params.bet === 'number'
              ? `#${outcome.params.number}`
              : t(`casino:roulette.bets.${outcome.params.bet}`),
        }),
      ];
    case 'wheel':
      return [
        WHEEL.map((segment, index) =>
          index === result.segment ? `**[${mult(segment.multiplier)}]**` : mult(segment.multiplier),
        ).join(' · '),
        `# 🎯 ${mult(result.multiplier)}`,
      ];
    default:
      return [];
  }
}

export function instantView(ctx, outcome) {
  const { t } = ctx;
  const heading = outcomeHeading(ctx, outcome.bet, outcome.payout);
  return view(
    card({
      accent: heading.accent,
      icon: GAME_ICONS[outcome.game],
      title: heading.title,
      subtitle: t(`casino:games.${outcome.game}`),
      body: [
        ...instantBody(ctx, outcome),
        '---',
        resultLines(ctx, outcome),
        progressLines(ctx, outcome.xp).join('\n') || null,
      ],
      rows: [againRow(ctx, outcome.game, outcome.bet, outcome.params)],
      footer: fairFooter(ctx, outcome.seeds),
    }),
  );
}

/* ───────────────────────────── scratch cards ───────────────────────────── */

export function scratchView(ctx, outcome, tier) {
  const { t, f } = ctx;
  const grid = outcome.result.grid;
  const lines = [0, 3, 6].map(
    (start) =>
      `# ${grid
        .slice(start, start + 3)
        .map((symbol) => `||${symbol}||`)
        .join('　')}`,
  );
  const net = outcome.payout;
  return view(
    card({
      accent: 'casino',
      icon: '🎟️',
      title: t('casino:scratch.title', { tier: t(`casino:scratch.tiers.${tier}`) }),
      subtitle: t('casino:scratch.subtitle'),
      body: [
        lines.join('\n'),
        '---',
        `||${net > 0n ? t('casino:scratch.won', { amount: f.money(net) }) : t('casino:scratch.lost')}||`,
        progressLines(ctx, outcome.xp).join('\n') || null,
      ],
      rows: [
        [
          button({
            id: ctx.id('again', tier),
            label: t('casino:scratch.another', { price: f.money(outcome.bet) }),
            emoji: '🎟️',
            style: 'primary',
          }),
        ],
      ],
      footer: fairFooter(ctx, outcome.seeds),
    }),
  );
}

/* ───────────────────────────── blackjack ───────────────────────────── */

export function blackjackView(ctx, session, { canDouble = true } = {}) {
  const { t, f } = ctx;
  const state = session.state;
  const bet = BigInt(state.bet);
  const finished = Boolean(state.finished);
  const dealerShown = finished ? handText(state.dealer) : `${cardText(state.dealer[0])} ${cardBack()}`;
  const dealerValue = finished ? handValue(state.dealer).total : handValue([state.dealer[0]]).total;
  const player = handValue(state.player);
  const body = [
    `**${t('casino:blackjack.dealer')}** · ${dealerValue}\n# ${dealerShown}`,
    `**${t('casino:blackjack.you')}** · ${player.total}${player.soft && player.total < 21 ? ` (${t('casino:blackjack.soft')})` : ''}\n# ${handText(state.player)}`,
  ];
  if (finished) {
    const payout = BigInt(state.payout);
    const heading = outcomeHeading(ctx, bet, payout);
    return view(
      card({
        accent: heading.accent,
        icon: '🃏',
        title: t(`casino:blackjack.outcomes.${state.outcome}`),
        subtitle: heading.title,
        body: [
          ...body,
          '---',
          resultLines(ctx, { bet, payout, multiplier: state.multiplier }),
          state.expired ? `-# ${t('casino:expired_note')}` : null,
        ],
        rows: [
          [
            button({
              id: ctx.id('bjnew', state.doubled ? bet / 2n : bet),
              label: t('casino:again', { bet: f.money(state.doubled ? bet / 2n : bet) }),
              emoji: '🔁',
              style: 'primary',
            }),
          ],
        ],
        footer: fairFooter(ctx, state.seeds),
      }),
    );
  }
  return view(
    card({
      accent: 'casino',
      icon: '🃏',
      title: t('casino:games.blackjack'),
      subtitle: t('casino:blackjack.subtitle', { bet: f.money(bet) }),
      body,
      rows: [
        [
          button({
            id: ctx.id('bj', session.id, 'hit'),
            label: t('casino:blackjack.hit'),
            emoji: '➕',
            style: 'primary',
          }),
          button({
            id: ctx.id('bj', session.id, 'stand'),
            label: t('casino:blackjack.stand'),
            emoji: '✋',
            style: 'success',
          }),
          button({
            id: ctx.id('bj', session.id, 'double'),
            label: t('casino:blackjack.double', { bet: f.money(bet) }),
            emoji: '💰',
            disabled: state.player.length !== 2 || !canDouble,
          }),
        ],
      ],
      footer: t('casino:blackjack.rules'),
    }),
  );
}

/* ───────────────────────────── mines ───────────────────────────── */

export function minesView(ctx, session) {
  const { t, f } = ctx;
  const state = session.state;
  const bet = BigInt(state.bet);
  const finished = Boolean(state.finished);
  const revealed = new Set(state.revealed);
  const mines = new Set(state.mines);
  const current = minesMultiplier(state.count, state.revealed.length);
  const next = minesMultiplier(state.count, state.revealed.length + 1);
  const grid = [];
  for (let rowIndex = 0; rowIndex < 5; rowIndex++) {
    const rowButtons = [];
    for (let col = 0; col < 5; col++) {
      const cell = rowIndex * 5 + col;
      let emoji = '▫️';
      let style = 'secondary';
      if (revealed.has(cell)) {
        emoji = '💎';
        style = 'success';
      } else if (finished && mines.has(cell)) {
        emoji = '💣';
        style = state.hit === cell ? 'danger' : 'secondary';
      }
      rowButtons.push(
        button({
          id: ctx.id('mine', session.id, cell),
          emoji,
          style,
          disabled: finished || revealed.has(cell),
        }),
      );
    }
    grid.push(rowButtons);
  }
  if (finished) {
    const payout = BigInt(state.payout);
    const heading = outcomeHeading(ctx, bet, payout);
    return view(
      card({
        accent: heading.accent,
        icon: state.hit !== undefined && state.hit !== null ? '💥' : '💰',
        title: heading.title,
        subtitle: t('casino:mines.subtitle', { mines: state.count, bet: f.money(bet) }),
        body: [
          state.hit !== undefined && state.hit !== null
            ? t('casino:mines.boom')
            : t('casino:mines.cashed', { multiplier: mult(state.multiplier) }),
          state.expired ? `-# ${t('casino:expired_note')}` : null,
        ],
        rows: [
          ...grid,
          [
            button({
              id: ctx.id('minesnew', bet, state.count),
              label: t('casino:again', { bet: f.money(bet) }),
              emoji: '🔁',
              style: 'primary',
            }),
          ],
        ],
      }),
    );
  }
  const cashout = BigInt(Math.floor(Number(bet) * current));
  return view(
    card({
      accent: 'casino',
      icon: '💣',
      title: t('casino:games.mines'),
      subtitle: t('casino:mines.subtitle', { mines: state.count, bet: f.money(bet) }),
      body: [
        t('casino:mines.status', {
          current: mult(current),
          next: mult(next),
          safe: 25 - state.count - state.revealed.length,
        }),
      ],
      rows: [
        ...grid,
        [
          button({
            id: ctx.id('mine', session.id, 'cashout'),
            label: t('casino:cashout', { amount: f.money(cashout) }),
            emoji: '💰',
            style: 'success',
            disabled: state.revealed.length === 0,
          }),
        ],
      ],
    }),
  );
}

/* ───────────────────────────── higher / lower ───────────────────────────── */

export function highLowView(ctx, session) {
  const { t, f } = ctx;
  const state = session.state;
  const bet = BigInt(state.bet);
  const shown = state.cards.slice(0, state.index + 1);
  const history = shown.length > 1 ? `-# ${shown.slice(0, -1).slice(-8).map(cardText).join(' → ')}` : null;
  const currentCard = shown.at(-1);
  if (state.finished) {
    const payout = BigInt(state.payout);
    const heading = outcomeHeading(ctx, bet, payout);
    return view(
      card({
        accent: heading.accent,
        icon: '🔼',
        title: heading.title,
        subtitle: t('casino:games.highlow'),
        body: [
          history,
          `# ${cardText(currentCard)}`,
          state.lost
            ? t('casino:highlow.wrong')
            : t('casino:highlow.cashed', { multiplier: mult(state.multiplier) }),
          '---',
          resultLines(ctx, { bet, payout, multiplier: state.multiplier }),
          state.expired ? `-# ${t('casino:expired_note')}` : null,
        ],
        rows: [
          [
            button({
              id: ctx.id('hlnew', bet),
              label: t('casino:again', { bet: f.money(bet) }),
              emoji: '🔁',
              style: 'primary',
            }),
          ],
        ],
        footer: fairFooter(ctx, state.seeds),
      }),
    );
  }
  const odds = highLowOdds(currentCard.rank);
  const higher =
    odds.higher > 0 ? Math.min(20, Math.floor(state.multiplier * highLowStep(odds.higher) * 100) / 100) : 0;
  const lower =
    odds.lower > 0 ? Math.min(20, Math.floor(state.multiplier * highLowStep(odds.lower) * 100) / 100) : 0;
  return view(
    card({
      accent: 'casino',
      icon: '🔼',
      title: t('casino:games.highlow'),
      subtitle: t('casino:highlow.subtitle', { bet: f.money(bet), multiplier: mult(state.multiplier) }),
      body: [history, `# ${cardText(currentCard)}`, `-# ${t('casino:highlow.rules')}`],
      rows: [
        [
          button({
            id: ctx.id('hl', session.id, 'higher'),
            label: t('casino:highlow.higher', { multiplier: mult(higher), chance: f.pct(odds.higher, true) }),
            emoji: '⬆️',
            style: 'primary',
            disabled: odds.higher <= 0,
          }),
          button({
            id: ctx.id('hl', session.id, 'lower'),
            label: t('casino:highlow.lower', { multiplier: mult(lower), chance: f.pct(odds.lower, true) }),
            emoji: '⬇️',
            style: 'primary',
            disabled: odds.lower <= 0,
          }),
        ],
        [
          button({
            id: ctx.id('hl', session.id, 'cashout'),
            label: t('casino:cashout', {
              amount: f.money(BigInt(Math.floor(Number(bet) * state.multiplier))),
            }),
            emoji: '💰',
            style: 'success',
            disabled: state.index === 0,
          }),
        ],
      ],
    }),
  );
}

/* ───────────────────────────── crash ───────────────────────────── */

const CRASH_STEPS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

function crashCurve(multiplier) {
  const height = Math.min(CRASH_STEPS.length - 1, Math.floor(Math.log2(Math.max(1, multiplier)) * 2));
  return CRASH_STEPS.slice(0, height + 1).join('');
}

export function crashView(ctx, session, current = 1) {
  const { t, f } = ctx;
  const state = session.state;
  const bet = BigInt(state.bet);
  if (state.finished) {
    const payout = BigInt(state.payout);
    const heading = outcomeHeading(ctx, bet, payout);
    return view(
      card({
        accent: heading.accent,
        icon: state.crashed ? '💥' : '🪂',
        title: heading.title,
        subtitle: t('casino:games.crash'),
        body: [
          `# ${state.crashed ? '💥' : '✅'} ${mult(state.crashed ? state.crashAt : state.cashedAt)}`,
          state.crashed
            ? t('casino:crash.crashed', { at: mult(state.crashAt) })
            : t('casino:crash.cashed', { at: mult(state.cashedAt), crash: mult(state.crashAt) }),
          '---',
          resultLines(ctx, { bet, payout, multiplier: state.multiplier }),
        ],
        rows: [
          [
            button({
              id: ctx.id('crashnew', bet, state.auto ?? 0),
              label: t('casino:again', { bet: f.money(bet) }),
              emoji: '🔁',
              style: 'primary',
            }),
          ],
        ],
        footer: fairFooter(ctx, state.seeds),
      }),
    );
  }
  const value = BigInt(Math.floor(Number(bet) * current));
  return view(
    card({
      accent: 'casino',
      icon: '🚀',
      title: t('casino:games.crash'),
      subtitle: t('casino:crash.subtitle', { bet: f.money(bet) }),
      body: [
        `# 🚀 ${mult(current)}`,
        `\`${crashCurve(current)}\``,
        state.auto ? `🎯 ${t('casino:crash.auto', { at: mult(state.auto) })}` : null,
      ],
      rows: [
        [
          button({
            id: ctx.id('crashout', session.id),
            label: t('casino:cashout', { amount: f.money(value) }),
            emoji: '🪂',
            style: 'success',
          }),
        ],
      ],
      footer: t('casino:crash.hint'),
    }),
  );
}

/* ───────────────────────────── race ───────────────────────────── */

const TRACK = 10;

function lane(position, horse) {
  const cells = Math.max(0, Math.min(TRACK, Math.floor(position * TRACK)));
  if (cells >= TRACK) return `${'▫️'.repeat(TRACK)}${horse}🏆`;
  return `${'▫️'.repeat(cells)}${horse}${'▫️'.repeat(TRACK - cells - 1)}🏁`;
}

export function raceView(ctx, session, { frame = null } = {}) {
  const { t, f } = ctx;
  const state = session.state;
  const board = raceBoard(state);
  if (frame !== null || state.finished || state.revealed) {
    const positions = frame ?? state.frames?.at(-1) ?? HORSES.map(() => 0);
    const finished = frame === null;
    const lines = HORSES.map((horse, i) => `\`${i + 1}\` ${lane(positions[i], horse)}`);
    const body = [lines.join('\n')];
    if (finished) {
      const winners = (state.results ?? []).filter((entry) => BigInt(entry.payout) > 0n);
      body.push(
        '---',
        t('casino:race.winner', {
          horse: `${HORSES[state.winner]} #${state.winner + 1}`,
          odds: mult(state.field.odds[state.winner]),
        }),
        winners.length
          ? winners
              .slice(0, 10)
              .map((entry) => `🏆 <@${entry.userId}> · ${f.money(BigInt(entry.payout))}`)
              .join('\n')
          : t('casino:race.no_winners'),
        `-# 🔐 ${t('casino:race.seed', { seed: state.seed })}`,
      );
    }
    return view(
      card({
        accent: finished ? 'success' : 'casino',
        icon: '🏇',
        title: t(finished ? 'casino:race.finished' : 'casino:race.running'),
        subtitle: t('casino:race.pool', { total: f.money(board.total), bettors: board.bettors }),
        body,
      }),
      { mentions: { users: [] } },
    );
  }
  const lines = HORSES.map((horse, i) => {
    const pool = board.pools[i];
    return `\`${i + 1}\` ${horse} **${mult(state.field.odds[i])}** · ${t('casino:race.form', { form: state.field.form[i] })}${pool > 0n ? ` · ${f.money(pool)}` : ''}`;
  });
  const horseButtons = HORSES.map((horse, i) =>
    button({
      id: ctx.publicId('racebet', session.id, i),
      label: `${i + 1} · ${mult(state.field.odds[i])}`,
      emoji: horse,
    }),
  );
  return view(
    card({
      accent: 'casino',
      icon: '🏇',
      title: t('casino:race.title'),
      subtitle: t('casino:race.subtitle', { when: f.rel(new Date(state.startsAt)) }),
      body: [
        lines.join('\n'),
        '---',
        `💰 ${t('casino:race.pool', { total: f.money(board.total), bettors: board.bettors })}`,
        `-# ${t('casino:race.hint')} · 🔐 \`${state.seedHash.slice(0, 16)}…\``,
      ],
      rows: [
        horseButtons.slice(0, 3),
        horseButtons.slice(3),
        [
          button({
            id: cid(ctx.module.prefix, 'racego', session.userId, session.id),
            label: t('casino:race.start'),
            emoji: '🚦',
            style: 'success',
            disabled: !state.bets.length,
          }),
        ],
      ],
    }),
  );
}

/* ───────────────────────────── duel ───────────────────────────── */

export function duelView(ctx, session) {
  const { t, f } = ctx;
  const state = session.state;
  const amount = BigInt(state.amount);
  const challenger = `<@${session.userId}>`;
  const opponent = `<@${state.opponent}>`;
  if (session.status === 'settled') {
    const rolls =
      state.game === 'dice'
        ? t('casino:duel.rolls', {
            a: challenger,
            ra: state.rolls.challenger,
            b: opponent,
            rb: state.rolls.opponent,
          })
        : t('casino:duel.flip', { side: t(`casino:coinflip.${state.rolls.side}`), a: challenger });
    return view(
      card({
        accent: 'success',
        icon: '⚔️',
        title: t('casino:duel.finished'),
        body: [
          rolls,
          `# 🏆 <@${state.winner}>`,
          t('casino:duel.prize', { amount: f.money(BigInt(state.prize)), rake: f.money(BigInt(state.rake)) }),
          `-# 🔐 ${t('casino:race.seed', { seed: state.seed })}`,
        ],
      }),
      { mentions: { users: [] } },
    );
  }
  if (session.status !== 'active') {
    return view(
      card({
        accent: 'neutral',
        icon: '⚔️',
        title: t(state.declined ? 'casino:duel.declined' : 'casino:duel.cancelled'),
        body: [t('casino:duel.refunded', { user: challenger, amount: f.money(amount) })],
      }),
    );
  }
  return view(
    card({
      accent: 'casino',
      icon: '⚔️',
      title: t('casino:duel.title'),
      subtitle: t('casino:duel.expires', { when: f.rel(session.expiresAt) }),
      body: [
        t('casino:duel.challenge', {
          a: challenger,
          b: opponent,
          game: t(`casino:games.${state.game}`),
          amount: f.money(amount),
        }),
        `-# ${t('casino:duel.terms', { prize: f.money(amount * 2n - BigInt(Math.floor(Number(amount * 2n) * setting('casino').duelRake))) })} · 🔐 \`${state.seedHash.slice(0, 16)}…\``,
      ],
      rows: [
        [
          button({
            id: ctx.publicId('duelok', session.id),
            label: t('casino:duel.accept'),
            emoji: '✅',
            style: 'success',
          }),
          button({
            id: ctx.publicId('duelno', session.id),
            label: t('casino:duel.decline'),
            emoji: '✖️',
            style: 'danger',
          }),
        ],
      ],
    }),
    { mentions: { users: [state.opponent] } },
  );
}

/* ───────────────────────────── limits & stats ───────────────────────────── */

export function limitsView(ctx, limits) {
  const { t, f } = ctx;
  const lossLine =
    limits.dailyLossLimit !== null
      ? `${f.money(limits.lossToday)} / ${f.money(limits.dailyLossLimit)}\n${f.bar(limits.lossToday, limits.dailyLossLimit)}`
      : `${f.money(limits.lossToday)} · ${t('casino:limits.no_limit')}`;
  const pending = limits.pendingAt
    ? `⏳ ${t('casino:limits.pending', { value: limits.pendingLimit === null ? t('casino:limits.no_limit') : f.money(limits.pendingLimit), when: f.rel(limits.pendingAt) })}`
    : null;
  return view(
    card({
      accent: 'casino',
      icon: '🛡️',
      title: t('casino:limits.title'),
      subtitle: t('casino:limits.subtitle'),
      body: [
        {
          fields: [
            [
              t('casino:limits.bets'),
              `${f.money(limits.minBet)} – ${f.money(limits.maxBet)} · VIP ${['—', 'I', 'II'][limits.vip] ?? limits.vip}`,
            ],
            [t('casino:limits.loss_today'), lossLine],
            [
              t('casino:limits.break'),
              limits.excludedUntil
                ? t('casino:limits.break_until', { when: f.rel(limits.excludedUntil) })
                : t('casino:limits.no_break'),
            ],
          ],
        },
        pending,
        `-# ${t('casino:limits.hint')}`,
      ],
      rows: [
        [
          button({ id: ctx.id('limitset'), label: t('casino:limits.set'), emoji: '✏️', style: 'primary' }),
          button({
            id: ctx.id('limitoff'),
            label: t('casino:limits.remove'),
            emoji: '♾️',
            disabled: limits.dailyLossLimit === null,
          }),
        ],
        [
          select({
            id: ctx.id('break'),
            placeholder: t('casino:limits.break_choose'),
            options: [1, 7, 30, 90].map((days) => ({
              label: t('casino:limits.break_days', { days }),
              value: String(days),
              emoji: '⏸️',
            })),
          }),
        ],
      ],
    }),
    { ephemeral: true },
  );
}

export function breakConfirmView(ctx, days) {
  const { t } = ctx;
  return view(
    card({
      accent: 'warning',
      icon: '⏸️',
      title: t('casino:limits.break_confirm_title', { days }),
      body: [t('casino:limits.break_confirm')],
      rows: [
        [
          button({
            id: ctx.id('breakok', days),
            label: t('casino:limits.break_confirm_button', { days }),
            emoji: '⏸️',
            style: 'danger',
          }),
          button({ id: ctx.id('limits'), label: t('common:cancel'), emoji: '✖️' }),
        ],
      ],
    }),
    { ephemeral: true },
  );
}

export function statsView(ctx, { stats, overview, days }) {
  const { t, f } = ctx;
  const lines = stats.length
    ? stats.map((row) => {
        const net = row.paid - row.wagered;
        return `${GAME_ICONS[row.game] ?? '🎲'} **${t(`casino:games.${row.game}`)}** · ${f.num(row.rounds)} · ${f.money(row.wagered, { compact: 'auto' })} → ${f.money(net, { sign: true, compact: 'auto' })}\n-# ${t('casino:stats.line', { wins: f.num(row.wins), rtp: f.pct(row.rtp, true) })}`;
      })
    : [t('casino:stats.empty')];
  const wagered = stats.reduce((sum, row) => sum + row.wagered, 0n);
  const paid = stats.reduce((sum, row) => sum + row.paid, 0n);
  return view(
    card({
      accent: 'casino',
      icon: '📊',
      title: t('casino:stats.title'),
      subtitle: t('casino:stats.subtitle', { days }),
      body: [
        lines.join('\n'),
        '---',
        `${t('casino:stats.total')} · ${f.money(wagered)} → ${f.money(paid - wagered, { sign: true })}`,
        `💎 ${t('casino:jackpot')} ${f.money(overview.jackpot)} · 🏦 ${t('casino:bankroll')} ${f.money(overview.bankroll, { compact: 'auto' })} · ${t('casino:max_win')} ${f.money(overview.maxWin, { compact: 'auto' })}`,
      ],
      footer: economyFooter(ctx),
    }),
    { ephemeral: true },
  );
}

/* ───────────────────────────── lottery ───────────────────────────── */

export function lotteryView(ctx, data) {
  const { t, f } = ctx;
  const { lottery, pot, mine, chance, last, maxTickets } = data;
  const lastLines = last.length
    ? last
        .map((draw) =>
          draw.winnerId
            ? `#${draw.id} · <@${draw.winnerId}> · ${f.money(draw.prize)}`
            : `#${draw.id} · ${t('casino:lottery.rolled_over')}`,
        )
        .join('\n')
    : t('casino:lottery.no_draws');
  const left = Math.max(0, maxTickets - mine);
  return view(
    card({
      accent: 'casino',
      icon: '🎫',
      title: t('casino:lottery.title'),
      subtitle: t('casino:lottery.draw', { date: f.ts(lottery.drawAt, 'F'), when: f.rel(lottery.drawAt) }),
      body: [
        `# 💰 ${f.money(pot)}`,
        {
          fields: [
            [
              t('casino:lottery.ticket'),
              `${f.money(lottery.ticketPrice)} · ${t('casino:lottery.sold', { count: f.num(lottery.totalTickets) })}`,
            ],
            [
              t('casino:lottery.yours'),
              `${f.num(mine)} / ${maxTickets} · ${t('casino:lottery.chance', { pct: f.pct(chance, true) })}`,
            ],
          ],
        },
        `-# ${t('casino:lottery.split')}`,
        '---',
        `**${t('casino:lottery.last')}**\n${lastLines}`,
      ],
      rows: [
        [1, 5, 10]
          .map((count) =>
            button({
              id: ctx.id('buy', count),
              label: t('casino:lottery.buy', { count, price: f.money(lottery.ticketPrice * BigInt(count)) }),
              emoji: '🎫',
              style: count === 1 ? 'primary' : 'secondary',
              disabled: left < count,
            }),
          )
          .concat(
            button({ id: ctx.id('buyq'), label: t('casino:lottery.custom'), emoji: '✏️', disabled: left < 1 }),
          ),
      ],
      footer: economyFooter(ctx),
    }),
    { mentions: { users: [] } },
  );
}

/* ───────────────────────────── fairness ───────────────────────────── */

export function fairView(ctx, seeds) {
  const { t } = ctx;
  const previous = seeds.previousServerSeed
    ? [
        `**${t('casino:fair.previous')}**`,
        `${t('casino:fair.server_seed')}: \`${seeds.previousServerSeed}\``,
        `${t('casino:fair.client_seed')}: \`${seeds.previousClientSeed}\` · ${t('casino:fair.rounds', { count: seeds.previousNonce })}`,
      ].join('\n')
    : `-# ${t('casino:fair.no_previous')}`;
  return view(
    card({
      accent: 'casino',
      icon: '🔐',
      title: t('casino:fair.title'),
      subtitle: t('casino:fair.subtitle'),
      body: [
        {
          fields: [
            [t('casino:fair.server_hash'), `\`${seeds.serverSeedHash}\``],
            [t('casino:fair.client_seed'), `\`${seeds.clientSeed}\``],
            [t('casino:fair.nonce'), `\`${seeds.nonce}\``],
          ],
        },
        '---',
        previous,
        `-# ${t('casino:fair.formula')}`,
      ],
      rows: [
        [
          button({ id: ctx.id('rotate'), label: t('casino:fair.rotate'), emoji: '🔄', style: 'primary' }),
          button({ id: ctx.id('client'), label: t('casino:fair.set_client'), emoji: '✏️' }),
          button({ id: ctx.id('verify'), label: t('casino:fair.verify'), emoji: '🧪' }),
        ],
      ],
    }),
    { ephemeral: true },
  );
}

export function verifyView(ctx, { game, valid, outcome, nonce, hash }) {
  const { t, f } = ctx;
  let summary;
  switch (game) {
    case 'coinflip':
      summary = t(`casino:coinflip.${outcome.result}`);
      break;
    case 'dice':
      summary = `🎲 ${f.fixed(outcome.roll)}`;
      break;
    case 'slots':
      summary = `${outcome.above.join(' ')}\n▶ ${outcome.reels.join(' ')} ◀\n${outcome.below.join(' ')}`;
      break;
    case 'roulette':
      summary = `${ROULETTE_ICON[outcome.color]} ${outcome.number}`;
      break;
    case 'wheel':
    case 'scratch':
      summary = outcome.grid ? outcome.grid.join(' ') : mult(outcome.multiplier);
      break;
    case 'crash':
      summary = `💥 ${mult(outcome.crashAt)}`;
      break;
    case 'mines':
      summary = t('casino:fair.mines_order', { order: outcome.order.join(', ') });
      break;
    case 'highlow':
      summary = outcome.cards.map(cardText).join(' → ');
      break;
    case 'blackjack':
      summary = `${t('casino:blackjack.you')}: ${handText(outcome.player)} · ${t('casino:blackjack.dealer')}: ${handText(outcome.dealer)}`;
      break;
    default:
      summary = '—';
  }
  return view(
    alert(
      valid === false ? 'warning' : 'success',
      t('casino:fair.verified_title', { game: t(`casino:games.${game}`), nonce }),
      [
        summary,
        valid === false
          ? `⚠️ ${t('casino:fair.hash_mismatch')}`
          : valid
            ? `✅ ${t('casino:fair.hash_ok')}`
            : null,
        hash ? `-# ${t('casino:fair.hash_of', { hash })}` : null,
      ]
        .filter(Boolean)
        .join('\n'),
    ),
    { ephemeral: true },
  );
}
