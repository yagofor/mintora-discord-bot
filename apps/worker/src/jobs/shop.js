import { maybeOpenBlackMarket, refreshDailyDeals } from '@mintora/core/shop/index.js';
import { job } from '../scheduler.js';

/** New daily deals right after midnight (and on start-up if none are active). */
job('shop-deals', '2 0 * * *', async () => ({ created: (await refreshDailyDeals()).length }));
job('shop-deals-check', '*/30 * * * *', async () => ({ created: (await refreshDailyDeals()).length }));

/** Every three hours the black market may open for two hours. */
job('black-market', '17 */3 * * *', async () => ({ opened: (await maybeOpenBlackMarket()).length }));
