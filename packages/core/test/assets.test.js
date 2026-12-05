import { inventory, propertySupply, referrals, userBusinesses, userPets, userProperties } from '@mintora/db';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  browseListings,
  buyListing,
  cancelListing,
  expireListings,
  listItem,
  myListings,
} from '../src/assets/auction.js';
import {
  autoCollectBusinesses,
  buyBusiness,
  collectBusinesses,
  ownedBusinesses,
  upgradeBusiness,
} from '../src/assets/businesses.js';
import { listPets, petState, playWithPet, renamePet, setActivePet } from '../src/assets/pets.js';
import { buyProperty, collectRent, ownedProperties, sellProperty } from '../src/assets/properties.js';
import { referralOverview, useReferralCode } from '../src/assets/referral.js';
import { cancelTrade, confirmTrade, startTrade, updateOffer } from '../src/assets/trade.js';
import { PROPERTY_MAP } from '../src/content/properties.js';
import { addItem, countItem } from '../src/items/index.js';
import { useItem } from '../src/items/use.js';
import { auditLedger, getUserBalances, post, sys, wallet } from '../src/ledger/index.js';
import { clearSentNotifications, sentNotifications } from '../src/ports/notifier.js';
import { addXp, boostMultiplier } from '../src/progression/levels.js';
import { buyItem } from '../src/shop/index.js';
import { getUser, updateUser } from '../src/users/index.js';
import { closeDb, createTestUser, dbAvailable, getDb, resetDatabase } from './helpers.js';

let op = 0;
const nextOp = () => `as-${++op}`;
const fund = (id, amount) =>
  getDb().transaction((tx) => post(tx, [{ from: sys('treasury'), to: wallet(id), amount, type: 'test' }]));
const player = async ({ level = 30, cash = 50_000_000n, fresh = false } = {}) => {
  const user = await createTestUser();
  await updateUser(null, user.id, {
    level,
    createdAt: fresh ? new Date() : new Date(Date.now() - 90 * 86_400_000),
  });
  if (cash > 0n) await fund(user.id, cash);
  return getUser(user.id);
};
const grant = (id, key, qty = 1) => getDb().transaction((tx) => addItem(tx, id, key, qty));
const walletOf = async (id) => (await getUserBalances(null, id)).wallet;
const expectAudit = async () => expect(await auditLedger()).toMatchObject({ ok: true });

describe.skipIf(!dbAvailable())('assets', () => {
  beforeEach(async () => {
    await resetDatabase();
    clearSentNotifications();
  });
  afterAll(async () => closeDb());

  it('pets hatch, get fed, grant their perk and level up', async () => {
    const user = await player();
    await buyItem({ userId: user.id, itemKey: 'egg_common', operationId: nextOp() });
    const hatched = await useItem({ userId: user.id, itemKey: 'egg_common', operationId: nextOp() });
    expect(hatched.effect.kind).toBe('pet');
    let [pet] = await listPets(null, user.id);
    expect(pet.active).toBe(true);
    let fresh = await getUser(user.id);
    expect(fresh.flags.pet.key).toBe(pet.petKey);
    expect(boostMultiplier(fresh, fresh.flags.pet.perk)).toBeGreaterThan(1);
    // a starving pet stops helping
    await getDb()
      .update(userPets)
      .set({ hunger: 30, lastFedAt: new Date(Date.now() - 5 * 3_600_000) })
      .where(eq(userPets.id, pet.id));
    expect(petState({ ...pet, hunger: 30, lastFedAt: new Date(Date.now() - 5 * 3_600_000) }).hungry).toBe(
      true,
    );
    await grant(user.id, 'pet_treat', 10);
    await useItem({ userId: user.id, itemKey: 'pet_treat', qty: 10, operationId: nextOp() });
    [pet] = await listPets(null, user.id);
    expect(pet.level).toBeGreaterThan(1);
    expect(petState(pet).hungry).toBe(false);
    fresh = await getUser(user.id);
    expect(new Date(fresh.flags.pet.activeUntil).getTime()).toBeGreaterThan(Date.now());
    await playWithPet({ userId: user.id });
    await expect(playWithPet({ userId: user.id })).rejects.toMatchObject({ key: 'assets:pets.errors.tired' });
    await expect(renamePet({ userId: user.id, petId: pet.id, name: '@' })).rejects.toMatchObject({
      key: 'assets:pets.errors.name',
    });
    expect((await renamePet({ userId: user.id, petId: pet.id, name: 'Mochi <3' })).name).toBe('Mochi 3');
    for (let i = 0; i < 2; i++) {
      await grant(user.id, 'egg_common');
      await useItem({ userId: user.id, itemKey: 'egg_common', operationId: nextOp() });
    }
    await grant(user.id, 'egg_common');
    await expect(
      useItem({ userId: user.id, itemKey: 'egg_common', operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'assets:pets.errors.slots' });
    const pets = await listPets(null, user.id);
    expect(pets.filter((entry) => entry.active)).toHaveLength(1);
    await setActivePet({ userId: user.id, petId: pets[2].id });
    expect((await getUser(user.id)).flags.pet.id).toBe(pets[2].id);
    await expectAudit();
  });

  it('properties: limited supply, rent, energy bonus and buyback', async () => {
    const user = await player();
    const bought = await buyProperty({ userId: user.id, key: 'studio', operationId: nextOp() });
    expect(bought.serial).toBe(1);
    expect((await getUser(user.id)).energyMax).toBe(100 + PROPERTY_MAP.get('studio').energyMax);
    await getDb()
      .update(userProperties)
      .set({ lastRentAt: new Date(Date.now() - 2 * 86_400_000) })
      .where(eq(userProperties.userId, user.id));
    const [owned] = await ownedProperties(null, user.id);
    expect(owned.pendingRent).toBeGreaterThan(0n);
    const before = await walletOf(user.id);
    const rent = await collectRent({ userId: user.id, operationId: nextOp() });
    expect(await walletOf(user.id)).toBe(before + rent.net);
    await expect(collectRent({ userId: user.id, operationId: nextOp() })).rejects.toMatchObject({
      key: 'assets:property.errors.no_rent',
    });
    await getDb()
      .update(propertySupply)
      .set({ issued: 20_000 })
      .where(eq(propertySupply.propertyKey, 'studio'));
    const other = await player();
    await expect(
      buyProperty({ userId: other.id, key: 'studio', operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'assets:property.errors.sold_out' });
    const sale = await sellProperty({ userId: user.id, propertyId: owned.id, operationId: nextOp() });
    expect(sale.paid).toBeGreaterThan(0n);
    expect((await getUser(user.id)).energyMax).toBe(100);
    const [supply] = await getDb()
      .select()
      .from(propertySupply)
      .where(eq(propertySupply.propertyKey, 'studio'));
    expect(supply.issued).toBe(19_999);
    await expect(
      buyProperty({ userId: (await player({ level: 5 })).id, key: 'studio', operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'common:level_locked' });
    await expectAudit();
  });

  it('businesses: slots, takings with inputs, upgrades and the auto manager', async () => {
    const user = await player({ level: 15 });
    await buyBusiness({ userId: user.id, key: 'lemonade', operationId: nextOp() });
    await expect(
      buyBusiness({ userId: user.id, key: 'food_truck', operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'assets:business.errors.slots' });
    await grant(user.id, 'business_license');
    const truck = await buyBusiness({ userId: user.id, key: 'food_truck', operationId: nextOp() });
    await grant(user.id, 'bread', 50);
    await getDb()
      .update(userBusinesses)
      .set({ lastCollectedAt: new Date(Date.now() - 4 * 3_600_000) })
      .where(eq(userBusinesses.userId, user.id));
    const pending = await ownedBusinesses(null, user.id);
    expect(pending.every((entry) => entry.pending.gross > 0n)).toBe(true);
    const collected = await collectBusinesses({ userId: user.id, operationId: nextOp() });
    expect(collected.net).toBeGreaterThan(0n);
    expect(collected.inputsUsed).toEqual([{ item: 'bread', qty: 4 }]);
    expect(await countItem(null, user.id, 'bread')).toBe(46);
    await expect(collectBusinesses({ userId: user.id, operationId: nextOp() })).rejects.toMatchObject({
      key: 'assets:business.errors.nothing',
    });
    await getDb()
      .update(userBusinesses)
      .set({ lastCollectedAt: new Date(Date.now() - 2 * 3_600_000) })
      .where(eq(userBusinesses.id, truck.row.id));
    const upgraded = await upgradeBusiness({
      userId: user.id,
      businessId: truck.row.id,
      operationId: nextOp(),
    });
    expect(upgraded.row.level).toBe(2);
    expect(upgraded.settled).toBeGreaterThan(0n);

    await grant(user.id, 'auto_manager');
    await useItem({ userId: user.id, itemKey: 'auto_manager', operationId: nextOp() });
    await getDb()
      .update(userBusinesses)
      .set({ lastCollectedAt: new Date(Date.now() - 3 * 3_600_000) })
      .where(eq(userBusinesses.userId, user.id));
    const auto = await autoCollectBusinesses();
    expect(auto).toEqual({ managed: 1, collected: 1 });
    await expectAudit();
  });

  it('auction house: escrowed listings, fees, commission and returns', async () => {
    const seller = await player();
    const buyer = await player();
    await grant(seller.id, 'iron_ingot', 20);
    const listing = await listItem({
      sellerId: seller.id,
      itemKey: 'iron_ingot',
      quantity: 10,
      askingPrice: 10_000n,
      operationId: nextOp(),
    });
    expect(await countItem(null, seller.id, 'iron_ingot')).toBe(10);
    expect((await myListings(seller.id)).map((entry) => entry.id)).toEqual([listing.id]);
    expect((await browseListings({ itemKey: 'iron_ingot' })).listings).toHaveLength(1);
    await expect(
      buyListing({ buyerId: seller.id, listingId: listing.id, operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'assets:auction.errors.own_listing' });
    const sellerBefore = await walletOf(seller.id);
    const result = await buyListing({ buyerId: buyer.id, listingId: listing.id, operationId: nextOp() });
    expect(result.commission).toBe(500n);
    expect(await walletOf(seller.id)).toBe(sellerBefore + 9_500n);
    expect(await countItem(null, buyer.id, 'iron_ingot')).toBe(10);
    expect(sentNotifications().some((entry) => entry.type === 'auction_sold')).toBe(true);
    await expect(
      buyListing({ buyerId: buyer.id, listingId: listing.id, operationId: nextOp() }),
    ).rejects.toMatchObject({ key: 'assets:auction.errors.gone' });

    // numbered collectibles keep their serial through the auction
    await buyItem({ userId: seller.id, itemKey: 'statue_mint', operationId: nextOp() });
    const statue = await listItem({
      sellerId: seller.id,
      itemKey: 'statue_mint',
      askingPrice: 500_000n,
      hours: 12,
      operationId: nextOp(),
    });
    expect(statue.instanceData.serial).toBe(1);
    await buyListing({ buyerId: buyer.id, listingId: statue.id, operationId: nextOp() });
    const [row] = await getDb()
      .select()
      .from(inventory)
      .where(and(eq(inventory.userId, buyer.id), eq(inventory.itemKey, 'statue_mint')));
    expect(row.serial).toBe(1);

    const rest = await listItem({
      sellerId: seller.id,
      itemKey: 'iron_ingot',
      quantity: 5,
      askingPrice: 2_000n,
      operationId: nextOp(),
    });
    await cancelListing({ sellerId: seller.id, listingId: rest.id });
    expect(await countItem(null, seller.id, 'iron_ingot')).toBe(10);
    const stale = await listItem({
      sellerId: seller.id,
      itemKey: 'iron_ingot',
      quantity: 5,
      askingPrice: 2_000n,
      operationId: nextOp(),
    });
    expect(await expireListings({ now: new Date(Date.now() + 25 * 3_600_000) })).toBe(1);
    expect(await countItem(null, seller.id, 'iron_ingot')).toBe(10);
    expect(stale.fee).toBeGreaterThan(0n);
    await buyItem({ userId: seller.id, itemKey: 'title_hustler', operationId: nextOp() });
    await expect(
      listItem({ sellerId: seller.id, itemKey: 'title_hustler', askingPrice: 1_000n, operationId: nextOp() }),
    ).rejects.toMatchObject({
      key: 'assets:auction.errors.not_tradeable',
    });
    await expectAudit();
  });

  it('trades: offers reset confirmations, the swap is atomic and taxed', async () => {
    const a = await player();
    const b = await player();
    await grant(a.id, 'iron_ingot', 30);
    await buyItem({ userId: b.id, itemKey: 'statue_mint', operationId: nextOp() });
    const trade = await startTrade({ userId: a.id, partnerId: b.id });
    await updateOffer({ sessionId: trade.id, userId: a.id, itemKey: 'iron_ingot', quantity: 25 });
    await updateOffer({ sessionId: trade.id, userId: a.id, coins: 10_000n });
    await updateOffer({ sessionId: trade.id, userId: b.id, itemKey: 'statue_mint', quantity: 1 });
    let step = await confirmTrade({ sessionId: trade.id, userId: a.id });
    expect(step.done).toBe(false);
    // b changes the offer → a must confirm again
    await updateOffer({ sessionId: trade.id, userId: b.id, itemKey: 'statue_mint', quantity: 1 });
    step = await confirmTrade({ sessionId: trade.id, userId: b.id });
    expect(step.done).toBe(false);
    const walletA = await walletOf(a.id);
    const walletB = await walletOf(b.id);
    step = await confirmTrade({ sessionId: trade.id, userId: a.id });
    expect(step.done).toBe(true);
    expect(await countItem(null, b.id, 'iron_ingot')).toBe(25);
    expect(await countItem(null, a.id, 'iron_ingot')).toBe(5);
    expect(await countItem(null, a.id, 'statue_mint')).toBe(1);
    expect(await walletOf(b.id)).toBe(walletB + 10_000n);
    expect(await walletOf(a.id)).toBeLessThan(walletA - 10_000n); // transfer tax on top
    const [statue] = await getDb()
      .select()
      .from(inventory)
      .where(and(eq(inventory.userId, a.id), eq(inventory.itemKey, 'statue_mint')));
    expect(statue.serial).toBe(1);
    await expect(updateOffer({ sessionId: trade.id, userId: a.id, coins: 1n })).rejects.toMatchObject({
      key: 'errors.session_expired',
    });

    const again = await startTrade({ userId: a.id, partnerId: b.id });
    await expect(
      updateOffer({ sessionId: again.id, userId: b.id, itemKey: 'iron_ingot', quantity: 99 }),
    ).rejects.toMatchObject({ key: 'errors:not_enough_items' });
    await cancelTrade({ sessionId: again.id, userId: b.id });
    const rookie = await player({ level: 3 });
    await expect(startTrade({ userId: a.id, partnerId: rookie.id })).rejects.toMatchObject({
      key: 'assets:trade.errors.locked',
    });
    await expectAudit();
  });

  it('referrals reward both players when the new one reaches level 5', async () => {
    const referrer = await player({ level: 20 });
    const friend = await player({ level: 1, cash: 0n, fresh: true });
    const overview = await referralOverview(referrer.id);
    expect(overview.code).toMatch(/^[A-Z2-9]{8}$/);
    await useReferralCode({ userId: friend.id, referralCode: overview.code.toLowerCase() });
    await expect(useReferralCode({ userId: friend.id, referralCode: overview.code })).rejects.toMatchObject({
      key: 'assets:referral.errors.already',
    });
    await updateUser(null, referrer.id, { createdAt: new Date() });
    const friendCode = (await referralOverview(friend.id)).code;
    await expect(useReferralCode({ userId: referrer.id, referralCode: friendCode })).rejects.toMatchObject({
      key: 'assets:referral.errors.cycle',
    });
    const before = await walletOf(referrer.id);
    await addXp(null, friend.id, 5_000, { source: 'test' });
    expect((await getUser(friend.id)).level).toBeGreaterThanOrEqual(5);
    expect(await walletOf(referrer.id)).toBeGreaterThan(before);
    const [row] = await getDb().select().from(referrals).where(eq(referrals.referredId, friend.id));
    expect(row.rewardedAt).not.toBeNull();
    expect(sentNotifications().some((entry) => entry.type === 'referral_reward')).toBe(true);
    expect((await referralOverview(referrer.id)).rewarded).toBe(1);
    await expectAudit();
  });
});
