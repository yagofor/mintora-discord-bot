import { COMPANIES } from '@mintora/core/content/companies.js';
import { post, sys, wallet } from '@mintora/core/ledger/index.js';
import { stockTick } from '@mintora/core/stocks/engine.js';
import { buyShares, startIpo, stockBoard } from '@mintora/core/stocks/trading.js';
import { updateUser } from '@mintora/core/users/index.js';
import { companies } from '@mintora/db';
import { inspectPayload } from '@mintora/discord-ui';
import { marketBoardImage } from '@mintora/discord-ui/canvas/index.js';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  closeDb,
  createTestUser,
  dbAvailable,
  getDb,
  resetDatabase,
} from '../../../packages/core/test/helpers.js';
import {
  goldView,
  ipoView,
  marketView,
  ordersView,
  portfolioView,
  renderMarketBoard,
  tickerView,
} from '../src/commands/finance/stocks.js';
import { fakeContext } from './fake-context.js';

const ok = (payload) => {
  const report = inspectPayload(payload);
  expect(report.problems).toEqual([]);
  expect(JSON.stringify(report.json)).not.toMatch(/stocks:[a-z_]+\./);
  return report;
};

describe('stock board canvas & layout', () => {
  it('renders stock tiles with subtext, owned badge, highlight and halted state', async () => {
    const png = await marketBoardImage({
      tiles: [
        {
          emoji: '💻',
          name: 'Nova Systems',
          sub: 'NOVA · Technology',
          price: '420',
          change: 0.042,
          points: [400, 405, 412, 420],
          owned: '× 12',
          highlight: true,
        },
        {
          emoji: '⛏️',
          name: 'Ironpeak Mining',
          sub: 'IRPK · Halted',
          price: '120',
          change: -0.095,
          points: [135, 130, 124, 120],
          owned: '× 1.2k',
          halted: true,
        },
      ],
    });
    expect(Buffer.isBuffer(png)).toBe(true);
    expect(png.subarray(0, 4).toString('hex')).toBe('89504e47');
  });

  it.each(['en', 'tr'])(
    'renderMarketBoard builds valid Components V2 across tabs & pages (%s)',
    async (locale) => {
      const stocks = COMPANIES.filter((c) => (c.kind ?? 'stock') === 'stock');
      const listed = stocks.map((company, idx) => ({
        company: { ...company, kind: 'stock', listed: true },
        price: company.price,
        change: idx === 0 ? 0.065 : idx === 1 ? -0.082 : 0.01 * ((idx % 3) - 1),
        points: [company.price * 0.96, company.price * 0.99, company.price],
        halted: company.ticker === 'IRPK',
      }));
      const ipos = [{ ticker: 'MEDX', name: 'Medixa Health', ipo: { price: 95, shares: 2_000_000 } }];
      const nova = listed.find((e) => e.company.ticker === 'NOVA').company;
      const pf = {
        positions: [
          { ticker: 'NOVA', shares: 25, value: 25 * nova.price, cost: 25 * 400, pnl: 500, company: nova },
        ],
        value: 25 * nova.price,
        cost: 25 * 400,
        pnl: 500,
      };
      const ctx = fakeContext({ id: '100000000000000001', level: 40 }, { locale, prefix: 'stocks' });

      // Page 1 & Page 2 of 14 stocks (PAGE_SIZE = 12)
      const p0 = await renderMarketBoard(ctx, { category: 'all', page: 0, listed, ipos, pf });
      expect(p0.files.length).toBe(1);
      expect(p0.files[0].name).toBe('stocks.png');
      const r0 = ok(p0);
      expect(JSON.stringify(r0.json)).toContain('1/2');
      expect(JSON.stringify(r0.json)).toContain('NOVA');

      const p1 = await renderMarketBoard(ctx, { category: 'all', page: 1, listed, ipos, pf });
      expect(p1.files.length).toBe(1);
      const r1 = ok(p1);
      expect(JSON.stringify(r1.json)).toContain('2/2');

      // Sector tabs & mine tab (with holdings and empty)
      for (const category of ['production', 'services', 'mine']) {
        const payload = await renderMarketBoard(ctx, { category, page: 0, listed, ipos, pf });
        expect(payload.files.length).toBe(1);
        ok(payload);
      }
      const emptyMine = await renderMarketBoard(ctx, {
        category: 'mine',
        page: 0,
        listed,
        ipos: [],
        pf: { positions: [], value: 0, cost: 0, pnl: 0 },
      });
      expect(emptyMine.files.length).toBe(0);
      ok(emptyMine);
    },
  );
});

describe.skipIf(!dbAvailable())('stock screens', () => {
  let user;
  beforeAll(async () => {
    await resetDatabase();
    user = await createTestUser();
    await updateUser(null, user.id, { level: 40 });
    await getDb().transaction(async (tx) => {
      await post(tx, [{ from: sys('treasury'), to: wallet(user.id), amount: 500_000n, type: 'test_seed' }]);
    });
    await stockTick();
    await stockTick({ now: new Date(Date.now() + 5 * 60_000) });
    await startIpo({ ticker: 'MEDX' });
  });
  afterAll(async () => closeDb());

  it('stockBoard returns listed stocks with sparklines, halt state and open IPOs', async () => {
    const board = await stockBoard();
    expect(board.listed.length).toBeGreaterThanOrEqual(12);
    expect(board.ipos.some((company) => company.ticker === 'MEDX')).toBe(true);
    for (const entry of board.listed) {
      expect(entry.points.length).toBeGreaterThanOrEqual(1);
      expect(entry.points.length).toBeLessThanOrEqual(24);
      expect(typeof entry.halted).toBe('boolean');
    }
  });

  it.each(['en', 'tr'])(
    'market board tabs, pagination, ticker chart, portfolio, orders, IPO, gold (%s)',
    async (locale) => {
      const ctx = fakeContext(user, { locale, prefix: 'stocks' });

      const allBoard = await marketView(ctx);
      expect(allBoard.files.length).toBe(1);
      expect(allBoard.files[0].name).toBe('stocks.png');
      ok(allBoard);

      for (const tab of ['all', 'production', 'services']) {
        const viewPayload = await marketView(ctx, tab, 0);
        expect(viewPayload.files.length).toBe(1);
        ok(viewPayload);
      }
      ok(await marketView(ctx, 'all', 1));
      const emptyMine = await marketView(ctx, 'mine', 0);
      expect(emptyMine.files.length).toBe(0);
      ok(emptyMine);

      const ticker = await tickerView(ctx, 'NOVA');
      expect(ticker.files.length).toBe(1);
      ok(ticker);
      ok(await portfolioView(ctx));
      ok(await ordersView(ctx));
      ok(await ipoView(ctx));
      ok(await goldView(fakeContext(user, { locale, prefix: 'gold' })));
    },
  );

  it('renders owned positions and halted stocks on the board', async () => {
    await buyShares({ userId: user.id, ticker: 'NOVA', shares: 10, operationId: 'stocks-screen-buy-1' });
    await getDb()
      .update(companies)
      .set({ haltedUntil: new Date(Date.now() + 10 * 60_000) })
      .where(eq(companies.ticker, 'IRPK'));

    for (const locale of ['en', 'tr']) {
      const ctx = fakeContext(user, { locale, prefix: 'stocks' });
      const board = await marketView(ctx, 'all', 0);
      expect(board.files.length).toBe(1);
      ok(board);

      const mine = await marketView(ctx, 'mine', 0);
      expect(mine.files.length).toBe(1);
      ok(mine);
    }
  });
});
