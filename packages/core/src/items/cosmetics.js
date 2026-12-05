import { users } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { grantBadge, grantTitle } from '../progression/cosmetics.js';

/**
 * Cosmetic items are kept when used: using one equips it (background, title)
 * or puts its badge on the profile (collectibles).
 */
async function setProfile(tx, userId, patch) {
  await tx
    .update(users)
    .set({ profile: sql`${users.profile} || ${JSON.stringify(patch)}::jsonb` })
    .where(eq(users.id, String(userId)));
}

async function useCosmetic({ tx, user, item }) {
  if (item.data?.background) {
    await setProfile(tx, user.id, { background: item.data.background });
    return {
      kind: 'equipped',
      message: 'assets:cosmetics.background_equipped',
      vars: { name: item.key },
      keep: true,
      consumed: 0,
    };
  }
  if (item.data?.title) {
    await grantTitle(tx, user.id, item.data.title);
    await setProfile(tx, user.id, { title: item.data.title });
    return {
      kind: 'equipped',
      message: 'assets:cosmetics.title_equipped',
      vars: { title: item.data.title },
      keep: true,
      consumed: 0,
    };
  }
  return { kind: 'nothing', message: 'assets:cosmetics.nothing', keep: true, consumed: 0 };
}

async function showCollectible({ tx, user, item }) {
  if (!item.data?.badge)
    return { kind: 'nothing', message: 'assets:cosmetics.nothing', keep: true, consumed: 0 };
  await grantBadge(tx, user.id, item.data.badge);
  return {
    kind: 'equipped',
    message: 'assets:cosmetics.badge_added',
    vars: { badge: item.data.badge },
    keep: true,
    consumed: 0,
  };
}

export function installCosmeticHandlers(register) {
  register('cosmetic', useCosmetic);
  register('collectible', showCollectible);
}
