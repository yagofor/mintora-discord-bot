import { news } from '@mintora/db';
import { and, desc, eq, gte, inArray } from 'drizzle-orm';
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
    now = new Date(),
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
      createdAt: now,
      expiresAt: new Date(now.getTime() + ttlHours * 3_600_000),
    })
    .returning();
  return row;
}

export async function recentNews(executor, { kind, sector, ticker, headlineKey, since }) {
  const db = executor ?? getDb();
  const filters = [gte(news.createdAt, since)];
  if (kind) filters.push(eq(news.kind, kind));
  if (sector) filters.push(eq(news.sector, sector));
  if (ticker) filters.push(eq(news.ticker, ticker));
  if (headlineKey) filters.push(eq(news.headlineKey, headlineKey));
  return db
    .select()
    .from(news)
    .where(and(...filters))
    .orderBy(desc(news.createdAt));
}

export async function latestNews(executor, { limit = 10 } = {}) {
  const db = executor ?? getDb();
  return db.select().from(news).orderBy(desc(news.id)).limit(limit);
}

export async function unpostedNews(executor, { limit = 10 } = {}) {
  const db = executor ?? getDb();
  return db.select().from(news).where(eq(news.posted, false)).orderBy(news.id).limit(limit);
}

/** Atomically claims unposted news rows so concurrent workers cannot double-post. */
export async function claimUnpostedNews(executor, { limit = 5 } = {}) {
  const db = executor ?? getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: news.id })
      .from(news)
      .where(eq(news.posted, false))
      .orderBy(news.id)
      .limit(limit)
      .for('update', { skipLocked: true });
    if (!rows.length) return [];
    const claimed = await tx
      .update(news)
      .set({ posted: true })
      .where(
        and(
          inArray(
            news.id,
            rows.map((row) => row.id),
          ),
          eq(news.posted, false),
        ),
      )
      .returning();
    return claimed.sort((a, b) => a.id - b.id);
  });
}

export async function markNewsPosted(executor, ids) {
  if (!ids.length) return;
  const db = executor ?? getDb();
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
