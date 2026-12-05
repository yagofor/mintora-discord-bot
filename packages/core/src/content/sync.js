import { companies, items, lotteries, propertySupply, worldState } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { nextDrawAt, ticketPrice } from '../casino/lottery.js';
import { ensureSeason as openSeason } from '../progression/season.js';
import { COMPANIES } from './companies.js';
import { ITEMS } from './items.js';
import { PROPERTIES } from './properties.js';

/**
 * Upserts code-defined content into the database. Rows edited in the panel
 * (`customized = true`) keep their overrides.
 */
export async function syncItems(db) {
  let count = 0;
  for (const [index, item] of ITEMS.entries()) {
    const values = {
      key: item.key,
      category: item.category,
      rarity: item.rarity ?? 'common',
      emoji: item.emoji ?? '📦',
      basePrice: item.price === undefined || item.price === null ? null : BigInt(item.price),
      sellValue: item.value === undefined ? null : BigInt(item.value),
      stackable: item.stackable ?? true,
      tradeable: item.tradeable ?? true,
      inShop: item.shop ?? false,
      levelReq: item.level ?? 1,
      maxSupply: item.maxSupply ?? null,
      data: item.data ?? {},
      sortOrder: index,
    };
    await db
      .insert(items)
      .values(values)
      .onConflictDoUpdate({
        target: items.key,
        set: { ...values, key: undefined, updatedAt: new Date() },
        setWhere: sql`${items.customized} = false`,
      });
    count++;
  }
  return count;
}

export async function syncCompanies(db) {
  let count = 0;
  for (const company of COMPANIES) {
    const [existing] = await db.select().from(companies).where(eq(companies.ticker, company.ticker));
    if (existing) {
      await db
        .update(companies)
        .set({
          name: company.name,
          emoji: company.emoji,
          sector: company.sector,
          volatility: company.volatility,
          dividendYield: company.dividendYield ?? 0,
        })
        .where(eq(companies.ticker, company.ticker));
    } else {
      await db.insert(companies).values({
        ticker: company.ticker,
        kind: company.kind ?? 'stock',
        sector: company.sector,
        name: company.name,
        emoji: company.emoji,
        totalShares: company.shares,
        floatShares: company.shares,
        price: company.price,
        prevClose: company.price,
        dayOpen: company.price,
        fundamental: company.price,
        volatility: company.volatility,
        dividendYield: company.dividendYield ?? 0,
        listed: company.listed ?? true,
        meta: company.meta ?? {},
      });
    }
    count++;
  }
  return count;
}

export async function syncProperties(db) {
  for (const property of PROPERTIES) {
    await db.insert(propertySupply).values({ propertyKey: property.key, issued: 0 }).onConflictDoNothing();
  }
  return PROPERTIES.length;
}

/** Gold reserves live in world state: the part that is still underground can be mined. */
export async function syncWorld(db) {
  const gold = COMPANIES.find((company) => company.ticker === 'GOLD');
  if (gold) {
    await db
      .insert(worldState)
      .values({ key: 'gold', value: { underground: gold.meta?.underground ?? 600_000, mined: 0 } })
      .onConflictDoNothing();
  }
  return 'ok';
}

export async function ensureLottery(db) {
  const [open] = await db.select().from(lotteries).where(eq(lotteries.status, 'open')).limit(1);
  if (open) return `open #${open.id}`;
  const [row] = await db
    .insert(lotteries)
    .values({ drawAt: nextDrawAt(), ticketPrice: ticketPrice() })
    .returning();
  return `created #${row.id}`;
}

export async function ensureSeason(db) {
  const season = await db.transaction((tx) => openSeason(tx));
  return `active S${season.number}`;
}

export async function syncAllContent(db) {
  return {
    items: await syncItems(db),
    companies: await syncCompanies(db),
    properties: await syncProperties(db),
    world: await syncWorld(db),
    lottery: await ensureLottery(db),
    season: await ensureSeason(db),
  };
}
