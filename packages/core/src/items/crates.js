import { affordable } from '../income/index.js';
import { post, sys, wallet } from '../ledger/index.js';
import { reward } from '../monetary/index.js';
import { incStat } from '../progression/stats.js';
import { random } from '../util/random.js';
import { addItem, countItem, getItem } from './index.js';

/**
 * Crate loot. Every crate rolls a coin pouch (paid from the treasury, scaled
 * like every reward) plus item drops from a weighted pool. Shop crates are a
 * mild money sink: their expected value is below the price, but the top
 * drops are worth far more.
 */
export const CRATE_LOOT = Object.freeze({
  common: {
    drops: [1, 2],
    coins: [600, 2_500],
    pool: [
      { item: 'bread', qty: [1, 3], weight: 12 },
      { item: 'coffee_cup', qty: [1, 2], weight: 10 },
      { item: 'energy_drink', qty: [1, 2], weight: 8 },
      { item: 'padlock', qty: [1, 2], weight: 8 },
      { item: 'pet_food', qty: [2, 5], weight: 6 },
      { item: 'iron_ingot', qty: [1, 3], weight: 6 },
      { item: 'plank', qty: [2, 5], weight: 6 },
      { item: 'energy_potion', qty: [1, 1], weight: 4 },
      { item: 'streak_freeze', qty: [1, 1], weight: 2 },
      { item: 'crate_rare', qty: [1, 1], weight: 1 },
    ],
  },
  rare: {
    drops: [2, 3],
    coins: [6_000, 22_000],
    pool: [
      { item: 'pizza', qty: [1, 3], weight: 10 },
      { item: 'energy_potion', qty: [1, 2], weight: 10 },
      { item: 'xp_boost', qty: [1, 1], weight: 8 },
      { item: 'work_boost', qty: [1, 1], weight: 6 },
      { item: 'streak_freeze', qty: [1, 2], weight: 6 },
      { item: 'cut_gem', qty: [1, 2], weight: 5 },
      { item: 'bg_midnight', qty: [1, 1], weight: 3 },
      { item: 'bg_ocean', qty: [1, 1], weight: 3 },
      { item: 'egg_common', qty: [1, 1], weight: 3 },
      { item: 'crate_epic', qty: [1, 1], weight: 1 },
    ],
  },
  epic: {
    drops: [2, 4],
    coins: [40_000, 140_000],
    pool: [
      { item: 'sushi', qty: [2, 4], weight: 10 },
      { item: 'xp_boost', qty: [1, 2], weight: 8 },
      { item: 'work_boost', qty: [1, 2], weight: 8 },
      { item: 'luck_potion', qty: [1, 1], weight: 6 },
      { item: 'jewelry', qty: [1, 2], weight: 5 },
      { item: 'bg_sunset', qty: [1, 1], weight: 3 },
      { item: 'bg_sakura', qty: [1, 1], weight: 3 },
      { item: 'egg_rare', qty: [1, 1], weight: 2 },
      { item: 'crate_legendary', qty: [1, 1], weight: 1 },
    ],
  },
  legendary: {
    drops: [3, 4],
    coins: [250_000, 900_000],
    pool: [
      { item: 'golden_feast', qty: [1, 2], weight: 8 },
      { item: 'luck_potion', qty: [1, 2], weight: 8 },
      { item: 'work_boost', qty: [2, 3], weight: 6 },
      { item: 'bg_neon', qty: [1, 1], weight: 4 },
      { item: 'bg_gold', qty: [1, 1], weight: 3 },
      { item: 'egg_rare', qty: [1, 1], weight: 3 },
      { item: 'egg_legendary', qty: [1, 1], weight: 1 },
      { item: 'bg_galaxy', qty: [1, 1], weight: 1 },
    ],
  },
  seasonal: {
    drops: [2, 3],
    coins: [60_000, 200_000],
    pool: [
      { item: 'xp_boost', qty: [1, 2], weight: 10 },
      { item: 'work_boost', qty: [1, 2], weight: 8 },
      { item: 'crate_rare', qty: [1, 2], weight: 8 },
      { item: 'bg_neon', qty: [1, 1], weight: 3 },
      { item: 'egg_rare', qty: [1, 1], weight: 3 },
      { item: 'season_relic', qty: [1, 1], weight: 1 },
    ],
  },
});

function pickDrop(pool, rng) {
  const available = pool.filter((entry) => getItem(entry.item)?.enabled);
  const total = available.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = rng() * total;
  for (const entry of available) {
    roll -= entry.weight;
    if (roll < 0) return entry;
  }
  return available.at(-1);
}

/** Pure roll of one crate (coins are real values). */
export function rollCrate(tier, rng = random) {
  const loot = CRATE_LOOT[tier] ?? CRATE_LOOT.common;
  const span = loot.drops[1] - loot.drops[0];
  const count = loot.drops[0] + Math.floor(rng() * (span + 1));
  const drops = [{ coins: Math.round(loot.coins[0] + rng() * (loot.coins[1] - loot.coins[0])) }];
  for (let i = 0; i < count; i++) {
    const entry = pickDrop(loot.pool, rng);
    if (!entry) continue;
    const qty = entry.qty[0] + Math.floor(rng() * (entry.qty[1] - entry.qty[0] + 1));
    const existing = drops.find((drop) => drop.item === entry.item);
    if (existing && getItem(entry.item)?.stackable) existing.qty += qty;
    else drops.push({ item: entry.item, qty, rarity: getItem(entry.item)?.rarity });
  }
  return drops;
}

async function openCrates({ tx, user, item, qty }) {
  const count = Math.min(10, qty);
  const tier = item.data?.crate ?? 'common';
  let coins = 0n;
  const merged = [];
  for (let i = 0; i < count; i++) {
    for (const drop of rollCrate(tier)) {
      if (drop.coins) {
        coins += reward(drop.coins);
        continue;
      }
      const target = merged.find((entry) => entry.item === drop.item && getItem(drop.item)?.stackable);
      if (target) target.qty += drop.qty;
      else merged.push({ ...drop });
    }
  }
  // unique cosmetics the player already owns (or rolled twice) become coins instead
  const granted = [];
  const seenUnique = new Set();
  for (const drop of merged) {
    const definition = getItem(drop.item);
    if (definition?.data?.unique) {
      const owned = seenUnique.has(drop.item) || (await countItem(tx, user.id, drop.item)) > 0;
      seenUnique.add(drop.item);
      if (owned) {
        coins += reward(Math.round(Number(definition.basePrice ?? 10_000n) * 0.3));
        continue;
      }
      granted.push({ ...drop, qty: 1 });
      continue;
    }
    granted.push(drop);
  }
  const paid = await affordable(tx, coins, { allowZero: true });
  if (paid > 0n) {
    await post(
      tx,
      [
        {
          from: sys('treasury'),
          to: wallet(user.id),
          amount: paid,
          type: 'crate_coins',
          meta: { crate: item.key, count },
        },
      ],
      { userId: user.id },
    );
  }
  for (const drop of granted) await addItem(tx, user.id, drop.item, drop.qty);
  await incStat(tx, user.id, 'crates_opened', count);
  return {
    kind: 'crate',
    crate: item.key,
    count,
    consumed: count,
    drops: [...(paid > 0n ? [{ coins: paid.toString() }] : []), ...granted],
  };
}

export function installCrateHandlers(register) {
  register('crate', openCrates);
}
