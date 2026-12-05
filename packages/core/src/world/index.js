import { worldState } from '@mintora/db';
import { eq } from 'drizzle-orm';
import { getDb } from '../db.js';

/** Small key/value store for runtime state shared by all processes (not admin settings). */
export async function getWorld(key, db = getDb()) {
  const [row] = await db.select().from(worldState).where(eq(worldState.key, key));
  return row?.value ?? null;
}

export async function setWorld(key, value, db = getDb()) {
  await db
    .insert(worldState)
    .values({ key, value })
    .onConflictDoUpdate({ target: worldState.key, set: { value, updatedAt: new Date() } });
  return value;
}
