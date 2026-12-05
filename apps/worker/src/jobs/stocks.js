import { purgeCandles, rollDailyClose, stockTick } from '@mintora/core/stocks/engine.js';
import {
  matchOrders,
  payDividends,
  settleIpos,
  startIpo,
  sweepExchange,
} from '@mintora/core/stocks/trading.js';
import { job } from '../scheduler.js';

/** Market tick + order matching every minute. */
job('stock-tick', '* * * * *', async () => {
  const tick = await stockTick();
  const orders = await matchOrders();
  return { ...tick, ...orders };
});

job('stock-close', '0 0 * * *', async () => rollDailyClose());

job('dividends', '0 20 * * 5', async () => ({ total: (await payDividends()).toString() }));

job('exchange-sweep', '30 1 * * *', async () => ({ swept: (await sweepExchange()).toString() }));

/** New listings twice a month while unlisted companies remain. */
job('ipo-start', '0 18 1,15 * *', async () => ({ started: Boolean(await startIpo()) }));

job('ipo-settle', '*/10 * * * *', async () => ({ settled: await settleIpos() }));

job('candles-purge', '50 4 * * *', async () => purgeCandles());
