import { LEVEL_ROLES } from '../content/support.js';

/**
 * Pure role-sync logic: which managed support-server roles a member should
 * have. Only these roles are ever added or removed automatically.
 */
export const MANAGED_ROLE_KEYS = Object.freeze([
  ...LEVEL_ROLES.map((role) => role.key),
  'top10',
  'champion',
  'supporter',
]);

export function levelRoleKey(user) {
  if (!user) return null;
  const level = (user.prestige ?? 0) > 0 ? 100 : user.level;
  return LEVEL_ROLES.find((role) => level >= role.level)?.key ?? null;
}

/** @returns {Set<string>} role keys the member should have */
export function desiredRoleKeys({ user, booster = false, top10 = false, champion = false }) {
  const keys = new Set();
  const level = levelRoleKey(user);
  if (level) keys.add(level);
  if (booster) keys.add('supporter');
  if (top10) keys.add('top10');
  if (champion) keys.add('champion');
  return keys;
}

/**
 * Role ids to add / remove for a member.
 * @param {string[]} current role ids the member has
 * @param {Set<string>} desired role keys
 * @param {Record<string, string>} roleIds key → role id
 */
export function roleChanges(current, desired, roleIds) {
  const have = new Set(current);
  const add = [];
  const remove = [];
  for (const key of MANAGED_ROLE_KEYS) {
    const id = roleIds[key];
    if (!id) continue;
    if (desired.has(key) && !have.has(id)) add.push(id);
    if (!desired.has(key) && have.has(id)) remove.push(id);
  }
  return { add, remove };
}
