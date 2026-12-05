import { news } from '@mintora/core';
import { burn, mint } from '@mintora/core/monetary/index.js';
import { formatter, inspectPayload, newsArticle, newsArticleView } from '@mintora/discord-ui';
import { translator } from '@mintora/i18n';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, createTestUser, dbAvailable, resetDatabase } from '../../../packages/core/test/helpers.js';
import newsCommand, { articleView, newsView } from '../src/commands/economy/news.js';
import { fakeContext } from './fake-context.js';

/** One sample row per article family (figures as the producers store them). */
const SAMPLES = [
  {
    kind: 'mint',
    headlineKey: 'news.mint',
    params: { amount: '50000000', pct: 0.5, inflation: 0.6 },
    impact: -0.05,
    importance: 3,
    data: {
      reason: 'stimulus',
      supplyBefore: '10000000000',
      supplyAfter: '10050000000',
      cpiBefore: 100,
      cpiAfter: 100.3,
      cpiLongRun: 100.6,
      confidenceBefore: 75,
      confidenceAfter: 74,
      rateBefore: 0.2,
      rateAfter: 0.26,
      stockShock: 0.0075,
      goldChange: 0.008,
    },
  },
  {
    kind: 'burn',
    headlineKey: 'news.burn',
    params: { amount: '20000000', pct: 0.2 },
    importance: 2,
    data: {
      reason: 'cleanup',
      supplyBefore: '10000000000',
      supplyAfter: '9980000000',
      confidenceBefore: 70,
      confidenceAfter: 70.1,
      cpi: 100,
    },
  },
  {
    kind: 'expansion',
    headlineKey: 'news.expansion',
    params: { amount: '5000000' },
    data: {
      supplyBefore: '10000000000',
      supplyAfter: '10005000000',
      referenceSupply: '10200000000',
      cpi: 100,
      pct: 0.05,
    },
  },
  ...['boom', 'expansion', 'stable', 'recession', 'crisis'].map((to) => ({
    kind: 'phase',
    headlineKey: `news.phase.${to}`,
    params: { from: 'stable', to },
    importance: 2,
    data: {
      cpi: 101,
      inflation7d: 0.004,
      confidence: 70,
      rate: 0.2,
      reserve: 0.3,
      activeUsers: 42,
      multiplier: 1.1,
    },
  })),
  {
    kind: 'stock',
    headlineKey: 'news:stock.halt',
    params: { name: 'Ironpeak', pct: 16 },
    ticker: 'IRPK',
    importance: 2,
    data: { name: 'Ironpeak', ticker: 'IRPK', from: 100, to: 116, move: 0.16, haltMinutes: 10 },
  },
  {
    kind: 'sector',
    headlineKey: 'news:sector.good.mining',
    params: { name: 'Ironpeak' },
    ticker: 'IRPK',
    impact: 0.05,
    data: { name: 'Ironpeak', ticker: 'IRPK', sector: 'mining', impact: 0.05, price: 120 },
  },
  {
    kind: 'sector',
    headlineKey: 'news:sector.bad.tech',
    params: { name: 'Nova' },
    ticker: 'NOVA',
    impact: -0.06,
    data: { name: 'Nova', ticker: 'NOVA', sector: 'tech', impact: -0.06, price: 80 },
  },
  {
    kind: 'stock',
    headlineKey: 'news:dividend',
    params: { name: 'Ironpeak', amount: '12000' },
    data: { name: 'Ironpeak', ticker: 'IRPK', perShare: 0.4, holders: 12, yield: 0.03, price: 120 },
  },
  {
    kind: 'ipo',
    headlineKey: 'news:ipo',
    params: { name: 'Harvest', price: '50' },
    importance: 2,
    data: {
      name: 'Harvest',
      ticker: 'HRVS',
      sector: 'farming',
      price: 50,
      shares: 50000,
      endsAt: new Date(Date.now() + 86_400_000).toISOString(),
    },
  },
  {
    kind: 'record',
    headlineKey: 'news:jackpot',
    params: { amount: '182500' },
    importance: 2,
    data: { game: 'slots', bet: '500', user: '123456789012345678' },
  },
  {
    kind: 'lottery',
    headlineKey: 'news:lottery',
    params: { amount: '90000' },
    importance: 2,
    data: { round: 4, tickets: 320, winnerTickets: 12, user: '123456789012345678' },
  },
  {
    kind: 'contract',
    headlineKey: 'news:contract_done',
    params: { item: 'wheat' },
    data: { item: 'wheat', participants: 18, buff: 'work_bonus', multiplier: 1.1 },
  },
  {
    kind: 'season',
    headlineKey: 'news:season',
    params: { season: 2, user: '123456789012345678' },
    importance: 2,
    data: { season: 2, winners: [] },
  },
  { kind: 'record', headlineKey: 'news:jackpot', params: { amount: '1000' } },
];

describe('economy news articles', () => {
  it.each(['en', 'tr'])('every article family renders completely (%s)', (locale) => {
    const i18n = { t: translator(locale), f: formatter(locale) };
    for (const [index, sample] of SAMPLES.entries()) {
      const item = { id: index + 1, createdAt: new Date(), impact: 0, importance: 1, ...sample };
      const article = newsArticle(i18n, item);
      const text = JSON.stringify(article);
      expect(text).not.toMatch(/\{\{|news[:.][a-z_]+\.[a-z_]/);
      if (Object.keys(item.data ?? {}).length) {
        expect(article.kind).not.toBe('generic');
        expect(article.lead?.length).toBeGreaterThan(20);
        expect(article.quote?.by).toContain('·');
      }
      const report = inspectPayload(newsArticleView(i18n, item));
      expect(report.problems).toEqual([]);
    }
  });
});

describe.skipIf(!dbAvailable())('/news screens', () => {
  let user;
  beforeAll(async () => {
    await resetDatabase();
    user = await createTestUser();
    await mint({ amount: 25_000_000n, reason: 'test print', actorId: user.id });
    await burn({ amount: 15_000_000n, reason: 'test burn', actorId: user.id });
  });
  afterAll(async () => closeDb());

  it('producers store figures and importance', async () => {
    const [latestBurn, latestMint] = await news.latestNews(null, { limit: 2 });
    expect(latestMint.kind).toBe('mint');
    expect(latestMint.importance).toBe(3);
    expect(BigInt(latestMint.data.supplyAfter) - BigInt(latestMint.data.supplyBefore)).toBe(25_000_000n);
    expect(latestBurn.kind).toBe('burn');
    expect(latestBurn.data.reason).toBe('test burn');
  });

  it.each(['en', 'tr'])('list, read and back (%s)', async (locale) => {
    const ctx = fakeContext(user, { locale, prefix: 'news' });
    const list = inspectPayload(await newsView(ctx));
    expect(list.problems).toEqual([]);
    expect(JSON.stringify(list.json)).toContain('"custom_id":"news:read:');
    const [latest] = await news.latestNews(null, { limit: 1 });
    const article = inspectPayload(await articleView(ctx, latest.id));
    expect(article.problems).toEqual([]);
    const json = JSON.stringify(article.json);
    expect(json).not.toMatch(/\{\{|"content":"news[:.]/);
    expect(json).toContain('news:page:');

    const read = fakeContext(user, { locale, prefix: 'news', values: [String(latest.id)] });
    read.interaction.isMessageComponent = () => true;
    read.parsed = { prefix: 'news', action: 'read', owner: user.id, args: ['1'] };
    await newsCommand.components.read(read);
    expect(read.sent.at(-1).kind).toBe('update');
  });
});
