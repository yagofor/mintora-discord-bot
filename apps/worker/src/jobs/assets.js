import { expireListings } from '@mintora/core/assets/auction.js';
import { autoCollectBusinesses } from '@mintora/core/assets/businesses.js';
import { job } from '../scheduler.js';

/** Expired auction listings go back to their sellers. */
job('auction-expire', '*/10 * * * *', async () => ({ expired: await expireListings() }));

/** Auto managers collect business takings every hour. */
job('business-autocollect', '5 * * * *', async () => autoCollectBusinesses());
