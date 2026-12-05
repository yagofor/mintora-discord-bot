import { RECIPE_MAP, RECIPES } from '../content/recipes.js';
import { getDb } from '../db.js';
import { AppError, ValidationError } from '../errors.js';
import { addItem, getInventory, getItem, removeItem } from '../items/index.js';
import { claimOperation, post, sys, wallet } from '../ledger/index.js';
import { price, recordActivity } from '../monetary/index.js';
import { addXp, isUnlocked } from '../progression/levels.js';
import { incStat } from '../progression/stats.js';
import { lockUser, spendEnergy } from '../users/index.js';

export { RECIPE_CATEGORIES, RECIPE_MAP, RECIPES } from '../content/recipes.js';

/** Inventory counts as a Map(itemKey → quantity). */
export async function inventoryCounts(executor, userId) {
  const counts = new Map();
  for (const row of await getInventory(executor, userId))
    counts.set(row.itemKey, (counts.get(row.itemKey) ?? 0) + row.quantity);
  return counts;
}

/** How many times a recipe can be crafted with what the user owns. */
export function recipeStatus(recipe, counts, user) {
  let max = Number.POSITIVE_INFINITY;
  const missing = [];
  for (const input of recipe.inputs) {
    const have = counts.get(input.item) ?? 0;
    max = Math.min(max, Math.floor(have / input.qty));
    if (have < input.qty) missing.push({ item: input.item, need: input.qty - have });
  }
  const levelOk = (user.prestige ?? 0) > 0 || user.level >= recipe.level;
  return { maxTimes: Number.isFinite(max) ? max : 0, missing, levelOk, canCraft: levelOk && max >= 1 };
}

export const feeOf = (recipe, times = 1) => price(recipe.fee) * BigInt(times);

/**
 * Crafts a recipe `times` times: consumes inputs, energy and a small fee,
 * produces the output and grants XP.
 */
export async function craft({ userId, recipeKey, times = 1, operationId, guildId }) {
  const recipe = RECIPE_MAP.get(recipeKey);
  if (!recipe) throw new AppError('work:craft.unknown');
  if (!Number.isInteger(times) || times < 1 || times > 50) throw new ValidationError('errors:invalid_amount');
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'craft', userId);
    const user = await lockUser(tx, userId);
    if (!isUnlocked(user, 'craft'))
      throw new AppError('common:level_locked', { level: 3, current: user.level });
    if (!((user.prestige ?? 0) > 0 || user.level >= recipe.level)) {
      throw new AppError('common:level_locked', { level: recipe.level, current: user.level });
    }
    for (const input of recipe.inputs) await removeItem(tx, user.id, input.item, input.qty * times);
    await spendEnergy(tx, user.id, recipe.energy * times);
    const fee = feeOf(recipe, times);
    await post(
      tx,
      [
        {
          from: wallet(user.id),
          to: sys('treasury'),
          amount: fee,
          type: 'craft_fee',
          meta: { recipe: recipe.key, times },
        },
      ],
      {
        userId: user.id,
        guildId,
      },
    );
    const quantity = recipe.qty * times;
    await addItem(tx, user.id, recipe.output, quantity);
    const output = getItem(recipe.output);
    await incStat(tx, user.id, 'crafted', quantity);
    await incStat(tx, user.id, `crafted_${recipe.category}`, quantity);
    await recordActivity(tx, {
      sector: output?.data?.sector ?? 'general',
      spend: fee,
      output: (Number(output?.sellValue ?? 10) * quantity) / 20,
    });
    const xp = await addXp(tx, user.id, recipe.xp * times, { source: 'craft' });
    return { recipe, times, quantity, fee, output, xp };
  });
}

/** Recipes of a category with their craftability for a user. */
export async function recipeBook(userId, user, category) {
  const counts = await inventoryCounts(null, userId);
  return RECIPES.filter((recipe) => !category || recipe.category === category).map((recipe) => ({
    recipe,
    ...recipeStatus(recipe, counts, user),
  }));
}
