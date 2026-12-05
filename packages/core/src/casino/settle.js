import { casinoRounds } from '@mintora/db';
import { sys, wallet } from '../ledger/index.js';
import { price } from '../monetary/index.js';
import { addXp } from '../progression/levels.js';
import { incStat, maxStat } from '../progression/stats.js';

/**
 * Ledger legs settling a bet. `from` is where the stake currently sits:
 * the player's wallet (instant games) or escrow (session games, races, duels).
 * Wins are paid from the casino bankroll, losses go to it.
 */
export function settlementLegs(userId, bet, payout, from, game) {
  const legs = [];
  if (payout >= bet) {
    if (from !== 'wallet')
      legs.push({
        from: sys('escrow'),
        to: wallet(userId),
        amount: bet,
        type: 'casino_refund',
        meta: { game },
      });
    if (payout > bet)
      legs.push({
        from: sys('casino'),
        to: wallet(userId),
        amount: payout - bet,
        type: 'casino_win',
        meta: { game },
      });
  } else {
    const source = from === 'wallet' ? wallet(userId) : sys('escrow');
    if (payout > 0n && from !== 'wallet')
      legs.push({
        from: sys('escrow'),
        to: wallet(userId),
        amount: payout,
        type: 'casino_refund',
        meta: { game },
      });
    legs.push({ from: source, to: sys('casino'), amount: bet - payout, type: 'casino_loss', meta: { game } });
  }
  return legs;
}

/** XP for a round: small, grows slowly with the (real) bet size, capped. */
export const roundXp = (bet) => Math.min(25, 2 + Math.floor(Number(bet) / Number(price(2_000) || 1n)));

/**
 * Records a finished round (history, stats, activity, XP).
 * @returns {Promise<any>} the XP result (level-ups for the response)
 */
export async function logRound(tx, { user, game, bet, payout, multiplier, result, seeds, guildId }) {
  await tx.insert(casinoRounds).values({
    userId: user.id,
    game,
    bet,
    payout,
    multiplier: Number.isFinite(multiplier) ? multiplier : 0,
    result: result ?? {},
    serverSeedHash: seeds?.serverSeedHash ?? null,
    clientSeed: seeds?.clientSeed ?? null,
    nonce: seeds?.nonce ?? null,
    guildId: guildId ?? null,
  });
  await incStat(tx, user.id, 'casino_rounds', 1);
  await incStat(tx, user.id, 'casino_wagered', Number(bet));
  if (payout > bet) {
    await incStat(tx, user.id, 'casino_wins', 1);
    await incStat(tx, user.id, 'casino_profit', Number(payout - bet));
    await maxStat(tx, user.id, 'biggest_win', Number(payout - bet));
  } else if (payout < bet) {
    await incStat(tx, user.id, 'casino_loss', Number(bet - payout));
  }
  // Bets are transfers, not production: recording them as output let casino
  // spam drag the demand factor (and so the CPI) around.
  return addXp(tx, user.id, roundXp(bet), { source: 'casino' });
}
