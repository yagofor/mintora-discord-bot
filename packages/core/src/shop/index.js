import { shopDeals, users } from '@mintora/db';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { SHOP_CATEGORIES } from '../content/items.js';
import { getDb } from '../db.js';
import { AppError, ValidationError } from '../errors.js';
import { addItem, allItems, countItem, getItem, requireItem } from '../items/index.js';
import { claimOperation, post, sys, wallet } from '../ledger/index.js';
import { price, recordActivity } from '../monetary/index.js';
import { incStat } from '../progression/stats.js';
import { setting } from '../settings/index.js';
import { vatRate } from '../tax/index.js';
import { lockUser } from '../users/index.js';
import { mulRate } from '../util/money.js';
import { randInt, random, shuffle } from '../util/random.js';
import { nextDayStart } from '../util/time.js';

/**
 * City shop. Prices follow the CPI, VAT is added on top and shown on the
 * receipt. Shop revenue goes to the treasury and a share of it is burned
 * (with taxes, the main money sinks). Daily deals sell a few items at a
 * discount in limited stock; now and then a black market opens with rare
 * goods at a premium.
 */

const SECTOR_BY_CATEGORY = Object.freeze({
  food: 'food',
  tool: 'mining',
  vehicle: 'logistics',
  cosmetic: 'entertainment',
  collectible: 'entertainment',
  crate: 'gaming',
  consumable: 'tech',
  security: 'tech',
  diploma: 'tech',
  upgrade: 'finance',
  pet_egg: 'farming',
  pet_food: 'farming',
});

/** Black market goods: items that are never in the shop, or shop items at a premium (real prices). */
export const BLACK_MARKET = Object.freeze([
  { item: 'egg_legendary', price: 2_500_000, weight: 1 },
  { item: 'crate_seasonal', price: 250_000, weight: 2 },
  { item: 'season_relic', price: 1_200_000, weight: 1 },
  { item: 'luck_potion', markup: 1.6, weight: 3 },
  { item: 'lawyer_card', markup: 1.5, weight: 3 },
  { item: 'crate_legendary', markup: 1.1, weight: 1 },
  { item: 'bodyguard', markup: 1.4, weight: 2 },
]);

export const isShopItem = (item) =>
  Boolean(item?.enabled && item.inShop && item.basePrice !== null && SHOP_CATEGORIES.includes(item.category));

const levelOk = (user, item) => (user.prestige ?? 0) > 0 || user.level >= (item.levelReq ?? 1);

/** Net unit price (before VAT) for an item, optionally discounted / marked up. */
export function unitPrice(item, { discount = 0, markup = 1, base = null } = {}) {
  const real = base ?? Number(item.basePrice ?? 0);
  const value = Number(price(real)) * (1 - discount) * markup;
  return BigInt(Math.max(1, Math.round(value)));
}

/** Receipt for a net amount: VAT added on top. */
export function receipt(net) {
  const vat = mulRate(net, vatRate());
  return { net, vat, total: net + vat, vatRate: vatRate() };
}

export function shopCatalog(user, category) {
  return allItems()
    .filter((item) => isShopItem(item) && (!category || item.category === category))
    .map((item) => ({ item, price: unitPrice(item), locked: !levelOk(user, item) }))
    .sort((a, b) => (a.price < b.price ? -1 : a.price > b.price ? 1 : 0));
}

async function activeDeal(tx, dealId, { forUpdate = false } = {}) {
  let query = tx
    .select()
    .from(shopDeals)
    .where(and(eq(shopDeals.id, Number(dealId)), gt(shopDeals.endsAt, new Date())));
  if (forUpdate) query = query.for('update');
  const [deal] = await query;
  return deal ?? null;
}

function dealPrice(deal, item) {
  if (deal.kind === 'black') {
    const entry = BLACK_MARKET.find((candidate) => candidate.item === deal.itemKey);
    if (entry?.price) return unitPrice(item, { base: entry.price });
    return unitPrice(item, { markup: deal.markup });
  }
  return unitPrice(item, { discount: deal.discount });
}

/**
 * Buys `qty` of an item (optionally through a deal).
 * @returns {Promise<{ item: any, qty: number, receipt: { net: bigint, vat: bigint, total: bigint }, serials: number[] }>}
 */
export async function buyItem({ userId, itemKey, qty = 1, dealId = null, operationId, db = getDb() }) {
  if (!Number.isInteger(qty) || qty < 1 || qty > 100) throw new ValidationError('errors:invalid_amount');
  return db.transaction(async (tx) => {
    await claimOperation(tx, operationId, 'shop', userId);
    const user = await lockUser(tx, userId);
    let item = requireItem(itemKey);
    let net;
    let deal = null;
    if (dealId) {
      deal = await activeDeal(tx, dealId, { forUpdate: true });
      if (!deal || deal.itemKey !== itemKey) throw new AppError('assets:shop.errors.deal_over');
      if (deal.sold + qty > deal.stock)
        throw new AppError('assets:shop.errors.sold_out', { left: Math.max(0, deal.stock - deal.sold) });
      const bought = Number(user.flags?.deals?.[deal.id] ?? 0);
      if (bought + qty > deal.perUser)
        throw new AppError('assets:shop.errors.deal_limit', { max: deal.perUser });
      net = dealPrice(deal, item) * BigInt(qty);
    } else {
      if (!isShopItem(item)) throw new AppError('assets:shop.errors.not_for_sale');
      net = unitPrice(item) * BigInt(qty);
    }
    item = getItem(itemKey);
    if (!levelOk(user, item))
      throw new AppError('common:level_locked', { level: item.levelReq, current: user.level });
    const owned = await countItem(tx, user.id, itemKey);
    if (item.data?.unique && owned + qty > 1) throw new AppError('assets:shop.errors.already_owned');
    if (item.data?.maxStack && owned + qty > item.data.maxStack)
      throw new AppError('assets:shop.errors.max_stack', { max: item.data.maxStack });
    if (!item.stackable && qty > 10) throw new ValidationError('errors:invalid_amount');

    const bill = receipt(net);
    const burnShare = setting('taxes').burnShare;
    const burned = mulRate(net, burnShare) + mulRate(bill.vat, burnShare);
    const legs = [
      {
        from: wallet(user.id),
        to: sys('treasury'),
        amount: net,
        type: 'shop_purchase',
        meta: { item: itemKey, qty, deal: deal?.id ?? null },
      },
      { from: wallet(user.id), to: sys('treasury'), amount: bill.vat, type: 'vat', meta: { item: itemKey } },
    ];
    if (burned > 0n)
      legs.push({
        from: sys('treasury'),
        to: null,
        amount: burned,
        type: 'burn_shop',
        meta: { item: itemKey },
      });
    await post(
      tx,
      legs.filter((leg) => leg.amount > 0n),
      { userId: user.id },
    );
    const added = await addItem(tx, user.id, itemKey, qty);
    if (deal) {
      await tx
        .update(shopDeals)
        .set({ sold: sql`${shopDeals.sold} + ${qty}` })
        .where(eq(shopDeals.id, deal.id));
      const active = await tx
        .select({ id: shopDeals.id })
        .from(shopDeals)
        .where(gt(shopDeals.endsAt, new Date()));
      const keep = new Set(active.map((row) => String(row.id)));
      const deals = Object.fromEntries(
        Object.entries(user.flags?.deals ?? {}).filter(([id]) => keep.has(id)),
      );
      deals[deal.id] = Number(deals[deal.id] ?? 0) + qty;
      await tx
        .update(users)
        .set({ flags: sql`${users.flags} || ${JSON.stringify({ deals })}::jsonb` })
        .where(eq(users.id, user.id));
    }
    await incStat(tx, user.id, 'shop_purchases', qty);
    await incStat(tx, user.id, 'shop_spent', Number(bill.total));
    await incStat(tx, user.id, 'taxes_paid', Number(bill.vat));
    await recordActivity(tx, { sector: SECTOR_BY_CATEGORY[item.category] ?? 'all', spend: bill.total });
    return { item, qty, receipt: bill, serials: added.serials, deal };
  });
}

/** Active deals of a kind with remaining stock and per-user purchases. */
export async function dealsFor(user, kind = 'daily', { db = getDb() } = {}) {
  const rows = await db
    .select()
    .from(shopDeals)
    .where(and(eq(shopDeals.kind, kind), gt(shopDeals.endsAt, new Date())))
    .orderBy(asc(shopDeals.id));
  return rows
    .map((deal) => {
      const item = getItem(deal.itemKey);
      if (!item) return null;
      return {
        deal,
        item,
        price: dealPrice(deal, item),
        regular: item.basePrice !== null ? unitPrice(item) : null,
        left: Math.max(0, deal.stock - deal.sold),
        bought: Number(user?.flags?.deals?.[deal.id] ?? 0),
      };
    })
    .filter(Boolean);
}

/** Worker (daily): new deals when the previous ones ended. */
export async function refreshDailyDeals({ db = getDb(), now = new Date(), count = 4 } = {}) {
  const [active] = await db
    .select({ id: shopDeals.id })
    .from(shopDeals)
    .where(and(eq(shopDeals.kind, 'daily'), gt(shopDeals.endsAt, now)))
    .limit(1);
  if (active) return [];
  const pool = allItems().filter(
    (item) => isShopItem(item) && !['collectible', 'upgrade', 'diploma', 'crate'].includes(item.category),
  );
  const picks = shuffle(pool).slice(0, count);
  const endsAt = nextDayStart(now);
  const rows = picks.map((item) => ({
    kind: 'daily',
    itemKey: item.key,
    discount: randInt(15, 40) / 100,
    stock: item.data?.unique ? randInt(5, 15) : randInt(20, 80),
    perUser: item.data?.unique ? 1 : 3,
    startsAt: now,
    endsAt,
  }));
  if (!rows.length) return [];
  return db.insert(shopDeals).values(rows).returning();
}

/** Worker (every few hours): sometimes opens the black market for two hours. */
export async function maybeOpenBlackMarket({
  db = getDb(),
  now = new Date(),
  chance = 0.35,
  force = false,
} = {}) {
  const [active] = await db
    .select({ id: shopDeals.id })
    .from(shopDeals)
    .where(and(eq(shopDeals.kind, 'black'), gt(shopDeals.endsAt, now)))
    .limit(1);
  if (active) return [];
  if (!force && random() >= chance) return [];
  const picks = [];
  const pool = BLACK_MARKET.filter((entry) => getItem(entry.item)?.enabled);
  while (picks.length < 3 && pool.length) {
    const total = pool.reduce((sum, entry) => sum + entry.weight, 0);
    let roll = random() * total;
    const index = pool.findIndex((entry) => {
      roll -= entry.weight;
      return roll < 0;
    });
    picks.push(...pool.splice(index === -1 ? pool.length - 1 : index, 1));
  }
  const endsAt = new Date(now.getTime() + 2 * 3_600_000);
  const rows = picks.map((entry) => ({
    kind: 'black',
    itemKey: entry.item,
    markup: entry.markup ?? 1,
    stock: randInt(5, 15),
    perUser: 1,
    startsAt: now,
    endsAt,
  }));
  return rows.length ? db.insert(shopDeals).values(rows).returning() : [];
}
