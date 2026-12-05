import { propertySupply, userProperties, users } from '@mintora/db';
import { and, asc, eq, sql } from 'drizzle-orm';
import { PROPERTIES, PROPERTY_MAP, RENT_CAP_DAYS } from '../content/properties.js';
import { getDb } from '../db.js';
import { AppError } from '../errors.js';
import { payIncome } from '../income/index.js';
import { claimOperation, post, sys, wallet } from '../ledger/index.js';
import { price, recordActivity, reward } from '../monetary/index.js';
import { incStat } from '../progression/stats.js';
import { setting } from '../settings/index.js';
import { receipt } from '../shop/index.js';
import { lockUser } from '../users/index.js';
import { mulRate } from '../util/money.js';

/**
 * Real estate with a hard global supply per tier. Properties pay rent (it
 * piles up for at most a few days), raise max energy and bank capacity, are
 * taxed weekly and can be sold back to the city for 70% of today's price,
 * which frees the unit for someone else.
 */
const DAY = 86_400_000;
export const BUYBACK_RATE = 0.7;

export const propertyPrice = (property) => price(property.price);

export async function propertyMarket(executor) {
  const db = executor ?? getDb();
  const supply = await db.select().from(propertySupply);
  const issued = Object.fromEntries(supply.map((row) => [row.propertyKey, row.issued]));
  return PROPERTIES.map((property) => ({
    ...property,
    issued: issued[property.key] ?? 0,
    left: property.limit - (issued[property.key] ?? 0),
    cost: propertyPrice(property),
  }));
}

export async function ownedProperties(executor, userId) {
  const db = executor ?? getDb();
  const rows = await db
    .select()
    .from(userProperties)
    .where(eq(userProperties.userId, String(userId)))
    .orderBy(asc(userProperties.id));
  const now = Date.now();
  return rows.map((row) => {
    const property = PROPERTY_MAP.get(row.propertyKey);
    const days = Math.min(RENT_CAP_DAYS, Math.max(0, (now - row.lastRentAt.getTime()) / DAY));
    const value = property ? property.rentPerDay * days : 0;
    return { ...row, property, pendingRent: value >= 1 ? reward(value) : 0n, full: days >= RENT_CAP_DAYS };
  });
}

export async function buyProperty({ userId, key, operationId, db = getDb() }) {
  const property = PROPERTY_MAP.get(key);
  if (!property) throw new AppError('assets:property.errors.unknown');
  return db.transaction(async (tx) => {
    await claimOperation(tx, operationId, 'property_buy', userId);
    const user = await lockUser(tx, userId);
    if (user.level < property.level && !(user.prestige > 0))
      throw new AppError('common:level_locked', { level: property.level, current: user.level });
    await tx.insert(propertySupply).values({ propertyKey: key, issued: 0 }).onConflictDoNothing();
    const [slot] = await tx
      .update(propertySupply)
      .set({ issued: sql`${propertySupply.issued} + 1` })
      .where(and(eq(propertySupply.propertyKey, key), sql`${propertySupply.issued} < ${property.limit}`))
      .returning();
    if (!slot) throw new AppError('assets:property.errors.sold_out', { limit: property.limit });
    const bill = receipt(propertyPrice(property));
    const burned = mulRate(bill.total, setting('taxes').burnShare);
    await post(
      tx,
      [
        {
          from: wallet(user.id),
          to: sys('treasury'),
          amount: bill.net,
          type: 'property_purchase',
          meta: { property: key },
        },
        {
          from: wallet(user.id),
          to: sys('treasury'),
          amount: bill.vat,
          type: 'vat',
          meta: { property: key },
        },
        { from: sys('treasury'), to: null, amount: burned, type: 'burn_property', meta: { property: key } },
      ].filter((leg) => leg.amount > 0n),
      { userId: user.id },
    );
    const [row] = await tx
      .insert(userProperties)
      .values({ userId: user.id, propertyKey: key, serial: slot.issued, purchasePrice: bill.net })
      .returning();
    if (property.energyMax)
      await tx
        .update(users)
        .set({ energyMax: user.energyMax + property.energyMax })
        .where(eq(users.id, user.id));
    await incStat(tx, user.id, 'properties_bought', 1);
    await incStat(tx, user.id, 'taxes_paid', Number(bill.vat));
    await recordActivity(tx, { sector: 'realestate', spend: bill.total });
    return { property, row, receipt: bill, serial: slot.issued };
  });
}

/** Collects the rent of every property (taxable income). */
export async function collectRent({ userId, operationId, db = getDb(), now = new Date() }) {
  return db.transaction(async (tx) => {
    await claimOperation(tx, operationId, 'rent', userId);
    const user = await lockUser(tx, userId);
    const rows = await tx
      .select()
      .from(userProperties)
      .where(eq(userProperties.userId, user.id))
      .for('update');
    let gross = 0n;
    for (const row of rows) {
      const property = PROPERTY_MAP.get(row.propertyKey);
      if (!property) continue;
      const days = Math.min(RENT_CAP_DAYS, Math.max(0, (now - row.lastRentAt) / DAY));
      const value = property.rentPerDay * days;
      if (value >= 1) gross += reward(value);
    }
    if (gross <= 0n) throw new AppError('assets:property.errors.no_rent');
    const paid = await payIncome(tx, { user, gross, type: 'rent', meta: { properties: rows.length } });
    await tx.update(userProperties).set({ lastRentAt: now }).where(eq(userProperties.userId, user.id));
    await incStat(tx, user.id, 'rent_income', Number(paid.net));
    await recordActivity(tx, { sector: 'realestate', output: Number(paid.gross) / 1000 });
    return paid;
  });
}

/** Sells a property back to the city (70% of today's price); the unit returns to the pool. */
export async function sellProperty({ userId, propertyId, operationId, db = getDb() }) {
  return db.transaction(async (tx) => {
    await claimOperation(tx, operationId, 'property_sell', userId);
    const user = await lockUser(tx, userId);
    const [row] = await tx
      .select()
      .from(userProperties)
      .where(and(eq(userProperties.id, Number(propertyId)), eq(userProperties.userId, user.id)))
      .for('update');
    if (!row) throw new AppError('assets:property.errors.not_owned');
    const property = PROPERTY_MAP.get(row.propertyKey);
    const value = mulRate(propertyPrice(property), BUYBACK_RATE);
    const paid = await payIncome(tx, {
      user,
      gross: value,
      type: 'property_sale',
      taxable: false,
      meta: { property: row.propertyKey },
    });
    await tx.delete(userProperties).where(eq(userProperties.id, row.id));
    await tx
      .update(propertySupply)
      .set({ issued: sql`GREATEST(0, ${propertySupply.issued} - 1)` })
      .where(eq(propertySupply.propertyKey, row.propertyKey));
    if (property.energyMax)
      await tx
        .update(users)
        .set({ energyMax: Math.max(100, user.energyMax - property.energyMax) })
        .where(eq(users.id, user.id));
    return { property, paid: paid.net };
  });
}
