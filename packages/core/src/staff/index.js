import { getEnv } from '@mintora/config';
import { staff } from '@mintora/db';
import { eq } from 'drizzle-orm';
import { audit } from '../audit/index.js';
import { getDb } from '../db.js';
import { PermissionError, ValidationError } from '../errors.js';

/** Staff roles from most to least privileged. */
export const ROLES = Object.freeze(['owner', 'admin', 'economist', 'moderator', 'support', 'viewer']);

export const PERMISSIONS = Object.freeze([
  'users.view',
  'users.edit',
  'users.ban',
  'economy.view',
  'economy.mint',
  'economy.settings',
  'market.manage',
  'casino.manage',
  'items.manage',
  'events.manage',
  'support.manage',
  'guilds.manage',
  'logs.view',
  'settings.manage',
  'announce',
  'staff.manage',
]);

const ROLE_PERMISSIONS = Object.freeze({
  owner: ['*'],
  admin: PERMISSIONS.filter((permission) => permission !== 'staff.manage'),
  economist: [
    'users.view',
    'economy.view',
    'economy.mint',
    'economy.settings',
    'market.manage',
    'casino.manage',
    'items.manage',
    'logs.view',
  ],
  moderator: ['users.view', 'users.ban', 'logs.view', 'support.manage', 'events.manage', 'economy.view'],
  support: ['users.view', 'logs.view', 'support.manage', 'economy.view'],
  viewer: ['users.view', 'economy.view', 'logs.view'],
});

const cache = new Map();
const TTL = 60_000;

export const isOwner = (userId) => getEnv().OWNER_IDS.includes(String(userId));

/** Staff record (owners from OWNER_IDS always resolve to role "owner"). */
export async function getStaff(userId, db = getDb()) {
  const id = String(userId);
  if (isOwner(id)) return { userId: id, role: 'owner', permissions: [] };
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const [row] = await db.select().from(staff).where(eq(staff.userId, id));
  cache.set(id, { at: Date.now(), value: row ?? null });
  return row ?? null;
}

export function permissionsOf(record) {
  if (!record) return [];
  return [...new Set([...(ROLE_PERMISSIONS[record.role] ?? []), ...(record.permissions ?? [])])];
}

export async function hasPermission(userId, permission, db) {
  const record = await getStaff(userId, db);
  const permissions = permissionsOf(record);
  return permissions.includes('*') || permissions.includes(permission);
}

export async function requirePermission(userId, permission, db) {
  if (!(await hasPermission(userId, permission, db)))
    throw new PermissionError('errors.no_permission', { permission });
}

export const isStaff = async (userId, db) => Boolean(await getStaff(userId, db));

export async function listStaff(db = getDb()) {
  const rows = await db.select().from(staff);
  const owners = getEnv()
    .OWNER_IDS.filter((id) => !rows.some((row) => row.userId === id))
    .map((id) => ({ userId: id, role: 'owner', permissions: [], note: 'OWNER_IDS' }));
  return [...owners, ...rows];
}

export async function setStaff(
  { userId, role, permissions = [], note, actorId, source = 'bot' },
  db = getDb(),
) {
  if (!ROLES.includes(role)) throw new ValidationError('errors.invalid_role');
  await requirePermission(actorId, 'staff.manage', db);
  if (role === 'owner' && !isOwner(actorId)) throw new PermissionError();
  const [before] = await db
    .select()
    .from(staff)
    .where(eq(staff.userId, String(userId)));
  const values = { userId: String(userId), role, permissions, note: note ?? null, addedBy: actorId };
  await db
    .insert(staff)
    .values(values)
    .onConflictDoUpdate({ target: staff.userId, set: { role, permissions, note: note ?? null } });
  cache.delete(String(userId));
  await audit(db, {
    actorId,
    action: 'staff.set',
    targetType: 'user',
    targetId: userId,
    before,
    after: values,
    source,
  });
}

export async function removeStaff({ userId, actorId, source = 'bot' }, db = getDb()) {
  await requirePermission(actorId, 'staff.manage', db);
  if (isOwner(userId)) throw new PermissionError('errors.cannot_remove_owner');
  const [before] = await db
    .select()
    .from(staff)
    .where(eq(staff.userId, String(userId)));
  await db.delete(staff).where(eq(staff.userId, String(userId)));
  cache.delete(String(userId));
  await audit(db, { actorId, action: 'staff.remove', targetType: 'user', targetId: userId, before, source });
}

export const clearStaffCache = () => cache.clear();
