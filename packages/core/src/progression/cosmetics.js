import { users } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';

/**
 * Titles and badges live in `users.profile` (`titles` / `badges` arrays).
 * Granting is idempotent: an entry is only appended once.
 */
async function appendUnique(tx, userId, field, value) {
  if (!value) return false;
  const [row] = await tx
    .update(users)
    .set({
      profile: sql`jsonb_set(${users.profile}, ${`{${field}}`}::text[], COALESCE(${users.profile}->${field}, '[]'::jsonb) || ${JSON.stringify([value])}::jsonb)`,
    })
    .where(
      sql`${users.id} = ${String(userId)} AND NOT (COALESCE(${users.profile}->${field}, '[]'::jsonb) ? ${value})`,
    )
    .returning({ id: users.id });
  return Boolean(row);
}

export const grantTitle = (tx, userId, title) => appendUnique(tx, userId, 'titles', title);
export const grantBadge = (tx, userId, badge) => appendUnique(tx, userId, 'badges', badge);

export async function cosmeticsOf(executor, userId) {
  const [row] = await executor
    .select({ profile: users.profile })
    .from(users)
    .where(eq(users.id, String(userId)));
  return {
    titles: row?.profile?.titles ?? [],
    badges: row?.profile?.badges ?? [],
    title: row?.profile?.title ?? null,
  };
}
