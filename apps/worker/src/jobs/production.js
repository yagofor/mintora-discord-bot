import { rotateContracts } from '@mintora/core/contracts/index.js';
import { recordMarketHistory } from '@mintora/core/market/index.js';
import { job } from '../scheduler.js';

/** Keeps three city contracts active and settles expired ones. */
job('contracts', '*/10 * * * *', async () => rotateContracts());

/** Hourly market price points (trends, charts). */
job('market-history', '5 * * * *', async () => ({ items: await recordMarketHistory() }));
