import { inventory, userAchievements, users } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { getDb } from '../db.js';
import { AppError } from '../errors.js';
import { getItem } from '../items/index.js';
import { rankOf } from '../leaderboards/index.js';
import { computeNetWorth } from '../networth/index.js';
import { getUser } from '../users/index.js';

/**
 * Profile customisation: an equipped title, a card background and up to
 * three showcased badges. Titles come from levels, seasons and title items;
 * backgrounds from cosmetic items; badges from achievements, seasons and
 * collectibles.
 */
export const MAX_SHOWCASE = 3;

async function ownedItems(db, userId) {
  const rows = await db
    .select({ itemKey: inventory.itemKey })
    .from(inventory)
    .where(eq(inventory.userId, String(userId)));
  return [...new Set(rows.map((row) => row.itemKey))].map(getItem).filter(Boolean);
}

export async function cosmeticOptions(userId, { db = getDb() } = {}) {
  const user = await getUser(userId, db);
  const owned = await ownedItems(db, userId);
  const titles = new Set(user?.profile?.titles ?? []);
  const badges = new Set(user?.profile?.badges ?? []);
  const backgrounds = new Set(['default']);
  for (const item of owned) {
    if (item.data?.title) titles.add(item.data.title);
    if (item.data?.background) backgrounds.add(item.data.background);
    if (item.category === 'collectible' && item.data?.badge) badges.add(item.data.badge);
  }
  return { titles: [...titles], badges: [...badges], backgrounds: [...backgrounds] };
}

async function patchProfile(db, userId, patch) {
  const [row] = await db
    .update(users)
    .set({ profile: sql`${users.profile} || ${JSON.stringify(patch)}::jsonb` })
    .where(eq(users.id, String(userId)))
    .returning();
  return row;
}

export async function equipTitle({ userId, title, db = getDb() }) {
  if (title && !(await cosmeticOptions(userId, { db })).titles.includes(title))
    throw new AppError('assets:profile.not_owned');
  return patchProfile(db, userId, { title: title || null });
}

export async function equipBackground({ userId, background, db = getDb() }) {
  const value = background || 'default';
  if (!(await cosmeticOptions(userId, { db })).backgrounds.includes(value))
    throw new AppError('assets:profile.not_owned');
  return patchProfile(db, userId, { background: value });
}

export async function setShowcase({ userId, badges = [], db = getDb() }) {
  const available = new Set((await cosmeticOptions(userId, { db })).badges);
  const picked = [...new Set(badges)].filter((badge) => available.has(badge)).slice(0, MAX_SHOWCASE);
  return patchProfile(db, userId, { showcase: picked });
}

/** Everything the profile card shows. */
export async function profileOverview(userId, { db = getDb() } = {}) {
  const user = await getUser(userId, db);
  if (!user) throw new AppError('errors:user_not_found');
  const worth = await computeNetWorth(db, userId);
  const rank = await rankOf('networth', userId, { db }).catch(() => null);
  const [{ tiers }] = await db
    .select({ tiers: sql`COALESCE(SUM(${userAchievements.tier}), 0)::int` })
    .from(userAchievements)
    .where(eq(userAchievements.userId, String(userId)));
  const options = await cosmeticOptions(userId, { db });
  const showcase = (user.profile?.showcase ?? []).filter((badge) => options.badges.includes(badge));
  return {
    user,
    netWorth: worth.total,
    worth,
    rank: rank?.rank ?? null,
    achievements: Number(tiers),
    title: user.profile?.title ?? null,
    background: user.profile?.background ?? 'default',
    showcase: showcase.length ? showcase : options.badges.slice(0, MAX_SHOWCASE),
    options,
  };
}
