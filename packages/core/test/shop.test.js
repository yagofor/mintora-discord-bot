import { inventory, shopDeals } from '@mintora/db';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { CRATE_LOOT, rollCrate } from '../src/items/crates.js';
import { countItem, getItem } from '../src/items/index.js';
import { useItem } from '../src/items/use.js';
import { auditLedger, getUserBalances, post, sys, wallet } from '../src/ledger/index.js';
import {
  cosmeticOptions,
  equipBackground,
  equipTitle,
  profileOverview,
  setShowcase,
} from '../src/progression/profile.js';
import { getStat } from '../src/progression/stats.js';
import {
  buyItem,
  dealsFor,
  maybeOpenBlackMarket,
  receipt,
  refreshDailyDeals,
  shopCatalog,
  unitPrice,
} from '../src/shop/index.js';
import { getUser, updateUser } from '../src/users/index.js';
import { createRng } from '../src/util/random.js';
import { closeDb, createTestUser, dbAvailable, getDb, resetDatabase } from './helpers.js';

let op = 0;
const nextOp = () => `sh-${++op}`;
const fund = (id, amount) =>
  getDb().transaction((tx) => post(tx, [{ from: sys('treasury'), to: wallet(id), amount, type: 'test' }]));
const player = async ({ level = 30, cash = 5_000_000n } = {}) => {
  const user = await createTestUser();
  await updateUser(null, user.id, { level, createdAt: new Date(Date.now() - 60 * 86_400_000) });
  if (cash > 0n) await fund(user.id, cash);
  return getUser(user.id);
};
const walletOf = async (id) => (await getUserBalances(null, id)).wallet;
const expectAudit = async () => expect(await auditLedger()).toMatchObject({ ok: true });

describe('crate loot', () => {
  it('every crate drops coins plus items from its pool', () => {
    const rng = createRng(9);
    for (const tier of Object.keys(CRATE_LOOT)) {
      for (let i = 0; i < 200; i++) {
        const drops = rollCrate(tier, rng);
        expect(drops[0].coins).toBeGreaterThanOrEqual(CRATE_LOOT[tier].coins[0]);
        const items = drops.slice(1);
        expect(items.length).toBeGreaterThanOrEqual(1);
        for (const drop of items) expect(getItem(drop.item)).not.toBeNull();
      }
    }
  });
});

describe.skipIf(!dbAvailable())('shop & cosmetics', () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => closeDb());

  it('charges CPI price + VAT, burns a share and records the purchase', async () => {
    const user = await player();
    const item = getItem('energy_potion');
    const bill = receipt(unitPrice(item) * 3n);
    expect(bill.total).toBe(bill.net + bill.vat);
    const supply = (await auditLedger()).supply;
    const result = await buyItem({
      userId: user.id,
      itemKey: 'energy_potion',
      qty: 3,
      operationId: nextOp(),
    });
    expect(result.receipt).toEqual(bill);
    expect(await walletOf(user.id)).toBe(5_000_000n - bill.total);
    expect(await countItem(null, user.id, 'energy_potion')).toBe(3);
    expect((await auditLedger()).supply).toBeLessThan(supply);
    expect(await getStat(null, user.id, 'shop_purchases')).toBe(3);
    await expectAudit();
  });

  it('enforces level locks, unique items, stack limits and funds', async () => {
    const rookie = await player({ level: 1 });
    await expect(
      buyItem({ userId: rookie.id, itemKey: 'bank_card_gold', operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'common:level_locked' });
    const user = await player();
    await buyItem({ userId: user.id, itemKey: 'bg_ocean', operationId: nextOp() });
    await expect(
      buyItem({ userId: user.id, itemKey: 'bg_ocean', operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'assets:shop.errors.already_owned' });
    await expect(
      buyItem({ userId: user.id, itemKey: 'energy_core', qty: 6, operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'assets:shop.errors.max_stack' });
    await expect(
      buyItem({ userId: user.id, itemKey: 'egg_legendary', operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'assets:shop.errors.not_for_sale' });
    const poor = await player({ cash: 10n });
    await expect(
      buyItem({ userId: poor.id, itemKey: 'crate_rare', operationId: nextOp() }),
    ).rejects.toThrow();
    expect(shopCatalog(rookie, 'upgrade').some((entry) => entry.locked)).toBe(true);
    await expectAudit();
  });

  it('limited collectibles are numbered until sold out', async () => {
    const user = await player({ cash: 10_000_000n });
    const first = await buyItem({ userId: user.id, itemKey: 'statue_mint', operationId: nextOp() });
    const second = await buyItem({ userId: user.id, itemKey: 'statue_mint', operationId: nextOp() });
    expect(first.serials).toEqual([1]);
    expect(second.serials).toEqual([2]);
    const rows = await getDb()
      .select()
      .from(inventory)
      .where(and(eq(inventory.userId, user.id), eq(inventory.itemKey, 'statue_mint')));
    expect(rows.map((row) => row.serial).sort()).toEqual([1, 2]);
  });

  it('daily deals: discount, stock and per-user limits', async () => {
    // deals are picked at random and may need a high level (up to 60)
    const user = await player({ level: 100 });
    const created = await refreshDailyDeals();
    expect(created).toHaveLength(4);
    expect(await refreshDailyDeals()).toHaveLength(0); // already active
    const [entry] = await dealsFor(user);
    expect(entry.price).toBeLessThan(entry.regular);
    const limit = entry.deal.perUser;
    await buyItem({
      userId: user.id,
      itemKey: entry.item.key,
      qty: limit,
      dealId: entry.deal.id,
      operationId: nextOp(),
    });
    await expect(
      buyItem({ userId: user.id, itemKey: entry.item.key, dealId: entry.deal.id, operationId: nextOp() }),
    ).rejects.toMatchObject({
      key: 'assets:shop.errors.deal_limit',
    });
    const [after] = await dealsFor(await getUser(user.id));
    expect(after.bought).toBe(limit);
    expect(after.left).toBe(entry.left - limit);
    await getDb().update(shopDeals).set({ sold: entry.deal.stock }).where(eq(shopDeals.id, entry.deal.id));
    const other = await player();
    await expect(
      buyItem({ userId: other.id, itemKey: entry.item.key, dealId: entry.deal.id, operationId: nextOp() }),
    ).rejects.toMatchObject({
      key: 'assets:shop.errors.sold_out',
    });
    await expectAudit();
  });

  it('black market sells rare goods for a limited time', async () => {
    const user = await player({ cash: 20_000_000n });
    expect(await maybeOpenBlackMarket({ chance: 0 })).toHaveLength(0);
    const opened = await maybeOpenBlackMarket({ force: true });
    expect(opened).toHaveLength(3);
    const deals = await dealsFor(user, 'black');
    const offer = deals[0];
    await buyItem({ userId: user.id, itemKey: offer.item.key, dealId: offer.deal.id, operationId: nextOp() });
    expect(await countItem(null, user.id, offer.item.key)).toBeGreaterThanOrEqual(1);
    await getDb()
      .update(shopDeals)
      .set({ endsAt: new Date(Date.now() - 1_000) })
      .where(eq(shopDeals.kind, 'black'));
    await expect(
      buyItem({
        userId: user.id,
        itemKey: deals[1].item.key,
        dealId: deals[1].deal.id,
        operationId: nextOp(),
      }),
    ).rejects.toMatchObject({
      key: 'assets:shop.errors.deal_over',
    });
    await expectAudit();
  });

  it('crates pay coins from the treasury and grant items', async () => {
    const user = await player();
    await buyItem({ userId: user.id, itemKey: 'crate_common', qty: 3, operationId: nextOp() });
    const before = await walletOf(user.id);
    const result = await useItem({ userId: user.id, itemKey: 'crate_common', qty: 3, operationId: nextOp() });
    expect(result.effect.kind).toBe('crate');
    expect(result.effect.count).toBe(3);
    expect(await countItem(null, user.id, 'crate_common')).toBe(0);
    const coins = result.effect.drops
      .filter((drop) => drop.coins)
      .reduce((sum, drop) => sum + BigInt(drop.coins), 0n);
    expect(await walletOf(user.id)).toBe(before + coins);
    for (const drop of result.effect.drops.filter((entry) => entry.item)) {
      expect(await countItem(null, user.id, drop.item)).toBeGreaterThanOrEqual(1);
    }
    expect(await getStat(null, user.id, 'crates_opened')).toBe(3);
    await expectAudit();
  });

  it('cosmetics equip without being consumed; profile shows the selection', async () => {
    const user = await player();
    await buyItem({ userId: user.id, itemKey: 'bg_sunset', operationId: nextOp() });
    await buyItem({ userId: user.id, itemKey: 'title_hustler', operationId: nextOp() });
    await buyItem({ userId: user.id, itemKey: 'statue_mint', operationId: nextOp() });
    await useItem({ userId: user.id, itemKey: 'bg_sunset', operationId: nextOp() });
    expect(await countItem(null, user.id, 'bg_sunset')).toBe(1);
    await useItem({ userId: user.id, itemKey: 'title_hustler', operationId: nextOp() });
    let overview = await profileOverview(user.id);
    expect(overview.background).toBe('sunset');
    expect(overview.title).toBe('hustler');
    const options = await cosmeticOptions(user.id);
    expect(options.badges).toContain('statue');
    expect(options.backgrounds).toEqual(expect.arrayContaining(['default', 'sunset']));
    await expect(equipBackground({ userId: user.id, background: 'galaxy' })).rejects.toMatchObject({
      key: 'assets:profile.not_owned',
    });
    await expect(equipTitle({ userId: user.id, title: 'mogul' })).rejects.toMatchObject({
      key: 'assets:profile.not_owned',
    });
    await equipBackground({ userId: user.id, background: 'default' });
    await equipTitle({ userId: user.id, title: null });
    await setShowcase({ userId: user.id, badges: ['statue', 'fake'] });
    overview = await profileOverview(user.id);
    expect(overview.background).toBe('default');
    expect(overview.title).toBeNull();
    expect(overview.showcase).toEqual(['statue']);
    expect(overview.netWorth).toBeGreaterThan(0n);
  });
});
