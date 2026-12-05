// Importing the casino modules registers their session-expiry handlers
// (abandoned games are resolved, unrun races refunded) before `expireSessions` runs.
import { balanceBankroll } from '@mintora/core/casino/index.js';
import { drawLottery } from '@mintora/core/casino/lottery.js';
import '@mintora/core/casino/pvp.js';
import { job } from '../scheduler.js';

/** Draws the weekly lottery once its draw time has passed (Sunday 20:00 local). */
job('lottery-draw', '*/5 * * * *', async () => {
  const result = await drawLottery();
  if (!result) return { drawn: false };
  return {
    drawn: true,
    lottery: Number(result.lottery.id),
    winner: result.winner,
    pot: result.pot.toString(),
    rolledOver: result.rolledOver.toString(),
  };
});

/** Keeps the casino bankroll near its target share of the money supply. */
job('casino-bankroll', '15 3 * * *', async () => {
  const result = await balanceBankroll();
  return Object.fromEntries(Object.entries(result).map(([key, value]) => [key, value.toString()]));
});
