import { inventory, items as itemsTable } from '@mintora/db';
import { and, asc, eq, sql } from 'drizzle-orm';
import { ITEM_MAP } from '../content/items.js';
import { getDb } from '../db.js';
import { AppError, NotFoundError } from '../errors.js';

/**
 * Item registry (code content + panel overrides from the `items` table) and
 * inventory operations. Stackable items use one row per user; instance items
 * (tools, vehicles, numbered collectibles) get one row each.
 */

let registry = new Map();
let loadedAt = 0;

function fromContent(item) {
  return {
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
    issued: 0,
    data: item.data ?? {},
    names: {},
    descriptions: {},
    enabled: true,
    custom: false,
  };
}

/** Reloads item definitions from the database (falls back to code content). */
export async function loadItems(db = getDb()) {
  const rows = await db.select().from(itemsTable).orderBy(asc(itemsTable.sortOrder));
  const next = new Map();
  for (const item of ITEM_MAP.values()) next.set(item.key, fromContent(item));
  for (const row of rows) next.set(row.key, row);
  registry = next;
  loadedAt = Date.now();
  return registry;
}

function ensureFresh() {
  if (!registry.size) {
    for (const item of ITEM_MAP.values()) registry.set(item.key, fromContent(item));
  }
  if (Date.now() - loadedAt > 60_000) {
    loadedAt = Date.now();
    loadItems().catch(() => {});
  }
}

export function getItem(key) {
  ensureFresh();
  return registry.get(key) ?? null;
}

export function requireItem(key) {
  const item = getItem(key);
  if (!item || !item.enabled) throw new NotFoundError('errors:unknown_item');
  return item;
}

export function allItems() {
  ensureFresh();
  return [...registry.values()].filter((item) => item.enabled);
}

export const itemsByCategory = (category) => allItems().filter((item) => item.category === category);

/* ───────────────────────────── Inventory ───────────────────────────── */

/**
 * Adds items to a user's inventory.
 * @returns {Promise<{ quantity: number, serials: number[] }>}
 */
export async function addItem(tx, userId, itemKey, quantity = 1, { durability, meta = {} } = {}) {
  const item = requireItem(itemKey);
  if (quantity <= 0) return { quantity: 0, serials: [] };
  if (item.stackable) {
    await tx
      .insert(inventory)
      .values({ userId: String(userId), itemKey, quantity, instance: false, meta })
      .onConflictDoUpdate({
        target: [inventory.userId, inventory.itemKey],
        targetWhere: sql`instance = false`,
        set: { quantity: sql`${inventory.quantity} + excluded.quantity` },
      });
    return { quantity, serials: [] };
  }
  const serials = [];
  for (let i = 0; i < quantity; i++) {
    let serial = null;
    if (item.maxSupply) {
      const [row] = await tx
        .update(itemsTable)
        .set({ issued: sql`${itemsTable.issued} + 1` })
        .where(and(eq(itemsTable.key, itemKey), sql`${itemsTable.issued} < ${itemsTable.maxSupply}`))
        .returning({ issued: itemsTable.issued });
      if (!row) throw new AppError('errors:out_of_stock');
      serial = row.issued;
      serials.push(serial);
    }
    await tx.insert(inventory).values({
      userId: String(userId),
      itemKey,
      quantity: 1,
      instance: true,
      durability: durability ?? item.data?.durability ?? null,
      serial,
      meta,
    });
  }
  return { quantity, serials };
}

/** Removes stackable items (or the oldest instances). Throws when not enough. */
export async function removeItem(tx, userId, itemKey, quantity = 1) {
  const item = requireItem(itemKey);
  if (item.stackable) {
    const owner = and(
      eq(inventory.userId, String(userId)),
      eq(inventory.itemKey, itemKey),
      eq(inventory.instance, false),
    );
    // Removing the whole stack deletes the row (quantity must stay > 0).
    const [deleted] = await tx
      .delete(inventory)
      .where(and(owner, eq(inventory.quantity, quantity)))
      .returning({ id: inventory.id });
    if (deleted) return;
    const [row] = await tx
      .update(inventory)
      .set({ quantity: sql`${inventory.quantity} - ${quantity}` })
      .where(and(owner, sql`${inventory.quantity} > ${quantity}`))
      .returning({ id: inventory.id });
    if (!row) {
      const have = await countItem(tx, userId, itemKey);
      throw new AppError('errors:not_enough_items', { have, item: itemKey });
    }
    return;
  }
  const rows = await tx
    .select({ id: inventory.id })
    .from(inventory)
    .where(and(eq(inventory.userId, String(userId)), eq(inventory.itemKey, itemKey)))
    .orderBy(asc(inventory.id))
    .limit(quantity)
    .for('update');
  if (rows.length < quantity)
    throw new AppError('errors:not_enough_items', { have: rows.length, item: itemKey });
  for (const row of rows) await tx.delete(inventory).where(eq(inventory.id, row.id));
}

/** Removes one specific instance row. */
export async function removeInstance(tx, userId, inventoryId) {
  const [row] = await tx
    .delete(inventory)
    .where(and(eq(inventory.id, Number(inventoryId)), eq(inventory.userId, String(userId))))
    .returning();
  if (!row) throw new AppError('errors:item_not_owned');
  return row;
}

/** Re-creates an instance item with its original serial / durability / meta (auctions, trades). */
export async function restoreInstance(tx, userId, itemKey, instance = {}) {
  const [row] = await tx
    .insert(inventory)
    .values({
      userId: String(userId),
      itemKey,
      quantity: 1,
      instance: true,
      durability: instance.durability ?? null,
      serial: instance.serial ?? null,
      meta: instance.meta ?? {},
    })
    .returning();
  return row;
}

export async function getInventory(executor, userId) {
  const db = executor ?? getDb();
  return db
    .select()
    .from(inventory)
    .where(eq(inventory.userId, String(userId)))
    .orderBy(asc(inventory.itemKey), asc(inventory.id));
}

export async function countItem(executor, userId, itemKey) {
  const db = executor ?? getDb();
  const [row] = await db
    .select({ total: sql`COALESCE(SUM(${inventory.quantity}), 0)` })
    .from(inventory)
    .where(and(eq(inventory.userId, String(userId)), eq(inventory.itemKey, itemKey)));
  return Number(row?.total ?? 0);
}

export const hasItem = async (executor, userId, itemKey) => (await countItem(executor, userId, itemKey)) > 0;

/** Sum of a numeric `data` field over all owned items (e.g. bankCapacity). */
export async function sumItemData(executor, userId, field) {
  const rows = await getInventory(executor, userId);
  let total = 0;
  const seenUnique = new Set();
  for (const row of rows) {
    const item = getItem(row.itemKey);
    const value = Number(item?.data?.[field] ?? 0);
    if (!value) continue;
    if (item.data.unique) {
      if (seenUnique.has(item.key)) continue;
      seenUnique.add(item.key);
      total += value;
      continue;
    }
    const stack = Math.min(row.quantity, item.data.maxStack ?? row.quantity);
    total += value * stack;
  }
  return total;
}

/** Display name of an item in a language (custom panel names win). */
export function itemName(item, t) {
  if (!item) return '?';
  const custom = item.names?.[t.locale] ?? item.names?.en;
  if (custom) return custom;
  const key = `items:${item.key}.name`;
  const value = t(key);
  return value === key ? item.key : value;
}

export function itemLabel(item, t, quantity) {
  const name = itemName(item, t);
  return `${item.emoji} ${quantity && quantity !== 1 ? `${quantity}× ` : ''}${name}`;
}
