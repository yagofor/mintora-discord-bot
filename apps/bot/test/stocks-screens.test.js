import { stockTick } from '@mintora/core/stocks/engine.js';
import { startIpo } from '@mintora/core/stocks/trading.js';
import { updateUser } from '@mintora/core/users/index.js';
import { inspectPayload } from '@mintora/discord-ui';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, createTestUser, dbAvailable, resetDatabase } from '../../../packages/core/test/helpers.js';
import {
  goldView,
  ipoView,
  marketView,
  ordersView,
  portfolioView,
  tickerView,
} from '../src/commands/finance/stocks.js';
import { fakeContext } from './fake-context.js';

const ok = (payload) => {
  const report = inspectPayload(payload);
  expect(report.problems).toEqual([]);
  expect(JSON.stringify(report.json)).not.toMatch(/stocks:[a-z_]+\./);
  return report;
};

describe.skipIf(!dbAvailable())('stock screens', () => {
  let user;
  beforeAll(async () => {
    await resetDatabase();
    user = await createTestUser();
    await updateUser(null, user.id, { level: 40 });
    await stockTick();
    await stockTick({ now: new Date(Date.now() + 5 * 60_000) });
    await startIpo({ ticker: 'MEDX' });
  });
  afterAll(async () => closeDb());

  it.each(['en', 'tr'])('market, ticker chart, portfolio, orders, IPO, gold (%s)', async (locale) => {
    const ctx = fakeContext(user, { locale, prefix: 'stocks' });
    ok(await marketView(ctx));
    const ticker = await tickerView(ctx, 'NOVA');
    expect(ticker.files.length).toBe(1);
    ok(ticker);
    ok(await portfolioView(ctx));
    ok(await ordersView(ctx));
    ok(await ipoView(ctx));
    ok(await goldView(fakeContext(user, { locale, prefix: 'gold' })));
  });
});
