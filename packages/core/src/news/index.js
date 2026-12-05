import { news } from '@mintora/db';
import { desc, eq } from 'drizzle-orm';
import { getDb } from '../db.js';
import { jsonSafe } from '../util/money.js';

/**
 * Economic news feed. Headlines are i18n keys + params so every reader sees
 * them in their own language; `data` keeps the figures of the moment
 * (before/after values, affected tickers…) for the full article. Some news
 * items move the stock market.
 */
export async function createNews(
  executor,
  {
    kind,
    headlineKey,
    params = {},
    data = {},
    importance = 1,
    sector = null,
    ticker = null,
    impact = 0,
    ttlHours = 24,
  },
) {
  const db = executor ?? getDb();
  const [row] = await db
    .insert(news)
    .values({
      kind,
      headlineKey,
      params: jsonSafe(params),
      data: jsonSafe(data),
      importance: Math.max(1, Math.min(3, Math.round(importance))),
      sector,
      ticker,
      impact,
      expiresAt: new Date(Date.now() + ttlHours * 3_600_000),
    })
    .returning();
  return row;
}

export async function latestNews(executor, { limit = 10 } = {}) {
  const db = executor ?? getDb();
  return db.select().from(news).orderBy(desc(news.id)).limit(limit);
}

export async function unpostedNews(executor, { limit = 10 } = {}) {
  const db = executor ?? getDb();
  return db.select().from(news).where(eq(news.posted, false)).orderBy(news.id).limit(limit);
}

export async function markNewsPosted(executor, ids) {
  if (!ids.length) return;
  const db = executor ?? getDb();
  const { inArray } = await import('drizzle-orm');
  await db.update(news).set({ posted: true }).where(inArray(news.id, ids));
}

export async function getNews(executor, id) {
  const db = executor ?? getDb();
  const [row] = await db
    .select()
    .from(news)
    .where(eq(news.id, Number(id)));
  return row ?? null;
}
