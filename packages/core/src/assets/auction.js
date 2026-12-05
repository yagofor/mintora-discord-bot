import { auctionListings, inventory, users } from '@mintora/db';
import { and, asc, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { AppError, ValidationError } from '../errors.js';
import { addItem, allItems, getItem, removeItem, restoreInstance } from '../items/index.js';
import { claimOperation, post, sys, wallet } from '../ledger/index.js';
import { price } from '../monetary/index.js';
import { notify } from '../ports/notifier.js';
import { incStat } from '../progression/stats.js';
import { setting } from '../settings/index.js';
import { lockUser, userLocale } from '../users/index.js';
import { mulRate } from '../util/money.js';

/**
 * Player auction house (buy-now listings). Listed items are held by the
 * listing itself (escrow); sellers pay a small listing fee, buyers pay the
 * asking price and the house keeps a commission. Both fees go to the
 * treasury and a share is burned. Expired listings return to the seller.
 */
export const LISTING_HOURS = Object.freeze([12, 24, 48]);
export const LISTING_FEE = 0.02;
export const COMMISSION = 0.05;
export const MAX_LISTINGS = 10;
export const PAGE_SIZE = 8;

const feeLegs = (from, amount, type, meta) => {
  const burned = mulRate(amount, setting('taxes').burnShare);
  return [
    { from, to: sys('treasury'), amount, type, meta },
    { from: sys('treasury'), to: null, amount: burned, type: 'burn_auction', meta },
  ].filter((leg) => leg.amount > 0n);
};

export const listingFee = (askingPrice) => {
  const fee = mulRate(askingPrice, LISTING_FEE);
  const minimum = price(50);
  return fee > minimum ? fee : minimum;
};

export async function listItem({
  sellerId,
  itemKey,
  quantity = 1,
  askingPrice,
  hours = 24,
  inventoryId = null,
  operationId,
  db = getDb(),
}) {
  const item = getItem(itemKey);
  if (!item?.enabled) throw new AppError('errors:unknown_item');
  if (!item.tradeable) throw new AppError('assets:auction.errors.not_tradeable');
  if (!LISTING_HOURS.includes(Number(hours))) throw new ValidationError('errors:invalid_input');
  if (typeof askingPrice !== 'bigint' || askingPrice < 1n || askingPrice > 100_000_000_000n)
    throw new ValidationError('errors:invalid_amount');
  const qty = item.stackable ? Math.round(Number(quantity)) : 1;
  if (!(qty >= 1 && qty <= 10_000)) throw new ValidationError('errors:invalid_amount');
  return db.transaction(async (tx) => {
    await claimOperation(tx, operationId, 'auction_list', sellerId);
    const seller = await lockUser(tx, sellerId);
    const [{ active }] = await tx
      .select({ active: sql`COUNT(*)::int` })
      .from(auctionListings)
      .where(and(eq(auctionListings.sellerId, seller.id), eq(auctionListings.status, 'active')));
    if (Number(active) >= MAX_LISTINGS)
      throw new AppError('assets:auction.errors.too_many', { max: MAX_LISTINGS });
    let instanceData = null;
    if (item.stackable) {
      await removeItem(tx, seller.id, itemKey, qty);
    } else {
      const condition = inventoryId
        ? and(
            eq(inventory.id, Number(inventoryId)),
            eq(inventory.userId, seller.id),
            eq(inventory.itemKey, itemKey),
          )
        : and(eq(inventory.userId, seller.id), eq(inventory.itemKey, itemKey));
      const [row] = await tx.select().from(inventory).where(condition).orderBy(asc(inventory.id)).limit(1);
      if (!row) throw new AppError('errors:item_not_owned');
      await tx.delete(inventory).where(eq(inventory.id, row.id));
      instanceData = { serial: row.serial, durability: row.durability, meta: row.meta };
    }
    const fee = listingFee(askingPrice);
    await post(tx, feeLegs(wallet(seller.id), fee, 'auction_fee', { item: itemKey }), { userId: seller.id });
    const [listing] = await tx
      .insert(auctionListings)
      .values({
        sellerId: seller.id,
        itemKey,
        quantity: qty,
        instanceData,
        price: askingPrice,
        fee,
        expiresAt: new Date(Date.now() + Number(hours) * 3_600_000),
      })
      .returning();
    await incStat(tx, seller.id, 'auction_listings', 1);
    return listing;
  });
}

async function giveListingItems(tx, userId, listing) {
  if (listing.instanceData) return restoreInstance(tx, userId, listing.itemKey, listing.instanceData);
  return addItem(tx, userId, listing.itemKey, listing.quantity);
}

export async function buyListing({ buyerId, listingId, operationId, db = getDb() }) {
  const result = await db.transaction(async (tx) => {
    await claimOperation(tx, operationId, 'auction_buy', buyerId);
    const [listing] = await tx
      .select()
      .from(auctionListings)
      .where(eq(auctionListings.id, Number(listingId)))
      .for('update');
    if (!listing || listing.status !== 'active' || listing.expiresAt <= new Date())
      throw new AppError('assets:auction.errors.gone');
    if (listing.sellerId === String(buyerId)) throw new AppError('assets:auction.errors.own_listing');
    const ids = [listing.sellerId, String(buyerId)].sort();
    for (const id of ids) await lockUser(tx, id);
    const commission = mulRate(listing.price, COMMISSION);
    await post(
      tx,
      [
        {
          from: wallet(buyerId),
          to: wallet(listing.sellerId),
          amount: listing.price - commission,
          type: 'auction_sale',
          counterpartyId: listing.sellerId,
          meta: { listing: listing.id },
        },
        ...feeLegs(wallet(buyerId), commission, 'auction_commission', { listing: listing.id }),
      ],
      { userId: String(buyerId) },
    );
    await giveListingItems(tx, buyerId, listing);
    const [closed] = await tx
      .update(auctionListings)
      .set({ status: 'sold', buyerId: String(buyerId), closedAt: new Date() })
      .where(eq(auctionListings.id, listing.id))
      .returning();
    await incStat(tx, listing.sellerId, 'auction_sales', 1);
    await incStat(tx, listing.sellerId, 'auction_income', Number(listing.price - commission));
    await incStat(tx, buyerId, 'auction_buys', 1);
    return { listing: closed, paid: listing.price, sellerGets: listing.price - commission, commission };
  });
  const [seller] = await db.select().from(users).where(eq(users.id, result.listing.sellerId));
  await notify('auction_sold', {
    userId: result.listing.sellerId,
    locale: userLocale(seller),
    itemKey: result.listing.itemKey,
    quantity: result.listing.quantity,
    amount: result.sellerGets,
  });
  return result;
}

export async function cancelListing({ sellerId, listingId, db = getDb() }) {
  return db.transaction(async (tx) => {
    const [listing] = await tx
      .select()
      .from(auctionListings)
      .where(and(eq(auctionListings.id, Number(listingId)), eq(auctionListings.sellerId, String(sellerId))))
      .for('update');
    if (!listing || listing.status !== 'active') throw new AppError('assets:auction.errors.gone');
    await giveListingItems(tx, listing.sellerId, listing);
    const [closed] = await tx
      .update(auctionListings)
      .set({ status: 'cancelled', closedAt: new Date() })
      .where(eq(auctionListings.id, listing.id))
      .returning();
    return closed;
  });
}

/** Worker: returns expired listings to their sellers. */
export async function expireListings({ db = getDb(), now = new Date(), limit = 200 } = {}) {
  const expired = await db
    .select({ id: auctionListings.id })
    .from(auctionListings)
    .where(and(eq(auctionListings.status, 'active'), lte(auctionListings.expiresAt, now)))
    .limit(limit);
  let count = 0;
  for (const { id } of expired) {
    await db.transaction(async (tx) => {
      const [listing] = await tx
        .select()
        .from(auctionListings)
        .where(eq(auctionListings.id, id))
        .for('update');
      if (!listing || listing.status !== 'active') return;
      await giveListingItems(tx, listing.sellerId, listing);
      await tx
        .update(auctionListings)
        .set({ status: 'expired', closedAt: now })
        .where(eq(auctionListings.id, id));
      count++;
    });
  }
  return count;
}

/** Active listings, cheapest unit price first. */
export async function browseListings({ itemKey = null, category = null, page = 1, db = getDb() } = {}) {
  const now = new Date();
  let keys = null;
  if (category) {
    keys = allItems()
      .filter((item) => item.category === category)
      .map((item) => item.key);
    if (!keys.length) return { listings: [], pages: 1 };
  }
  const where = and(
    eq(auctionListings.status, 'active'),
    gt(auctionListings.expiresAt, now),
    itemKey ? eq(auctionListings.itemKey, itemKey) : undefined,
    keys ? inArray(auctionListings.itemKey, keys) : undefined,
  );
  const [{ total }] = await db.select({ total: sql`COUNT(*)::int` }).from(auctionListings).where(where);
  const listings = await db
    .select()
    .from(auctionListings)
    .where(where)
    .orderBy(
      sql`${auctionListings.price}::numeric / GREATEST(${auctionListings.quantity}, 1)`,
      asc(auctionListings.id),
    )
    .limit(PAGE_SIZE)
    .offset((Math.max(1, page) - 1) * PAGE_SIZE);
  return { listings, pages: Math.max(1, Math.ceil(Number(total) / PAGE_SIZE)) };
}

export async function getListing(listingId, { db = getDb() } = {}) {
  const [row] = await db
    .select()
    .from(auctionListings)
    .where(eq(auctionListings.id, Number(listingId)));
  return row ?? null;
}

export async function myListings(userId, { db = getDb() } = {}) {
  return db
    .select()
    .from(auctionListings)
    .where(and(eq(auctionListings.sellerId, String(userId)), eq(auctionListings.status, 'active')))
    .orderBy(asc(auctionListings.expiresAt));
}
