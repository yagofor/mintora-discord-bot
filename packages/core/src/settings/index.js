import { CHANNELS, listen, notify, settings as settingsTable } from '@mintora/db';
import { getDb } from '../db.js';
import { DEFAULT_SETTINGS } from './defaults.js';

export { DEFAULT_SETTINGS } from './defaults.js';

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Deep merge where arrays and primitives in `override` replace the base. */
export function deepMerge(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) return override === undefined ? base : override;
  const result = { ...base };
  for (const [key, value] of Object.entries(override)) {
    result[key] = isPlainObject(value) && isPlainObject(base[key]) ? deepMerge(base[key], value) : value;
  }
  return result;
}

let stored = {};
let merged = structuredClone(DEFAULT_SETTINGS);
let loaded = false;
let unsubscribe;
const listeners = new Set();

function rebuild() {
  const next = structuredClone(DEFAULT_SETTINGS);
  for (const [key, value] of Object.entries(stored)) {
    next[key] = key in next ? deepMerge(next[key], value) : value;
  }
  merged = next;
  for (const listener of listeners) listener(merged);
}

/** Loads overrides from the database into memory. */
export async function loadSettings(db = getDb()) {
  const rowsList = await db.select().from(settingsTable);
  stored = Object.fromEntries(rowsList.map((row) => [row.key, row.value]));
  loaded = true;
  rebuild();
  return merged;
}

/** Keeps this process in sync with changes made by other processes (panel, bot). */
export async function watchSettings() {
  if (unsubscribe) return unsubscribe;
  unsubscribe = await listen([CHANNELS.settings], () => {
    loadSettings().catch(() => {});
  });
  return unsubscribe;
}

/**
 * Synchronous accessor. Falls back to defaults if settings were not loaded yet.
 * @template {keyof typeof DEFAULT_SETTINGS} K
 * @param {K} key
 * @returns {(typeof DEFAULT_SETTINGS)[K]}
 */
export function setting(key) {
  return merged[key];
}

export const allSettings = () => merged;
export const storedSettings = () => stored;
export const settingsLoaded = () => loaded;

/** Subscribe to in-process changes. */
export function onSettingsChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Persists an override (partial objects are merged with the existing override).
 * @param {string} key
 * @param {unknown} value
 * @param {{ actorId?: string, replace?: boolean, db?: any }} [options]
 */
export async function updateSetting(key, value, { actorId, replace = false, db = getDb() } = {}) {
  const next = replace || !isPlainObject(value) ? value : deepMerge(stored[key] ?? {}, value);
  await db
    .insert(settingsTable)
    .values({ key, value: next, updatedBy: actorId ?? null })
    .onConflictDoUpdate({
      target: settingsTable.key,
      set: { value: next, updatedAt: new Date(), updatedBy: actorId ?? null },
    });
  stored = { ...stored, [key]: next };
  rebuild();
  await notify(db, CHANNELS.settings, { key });
  return merged[key];
}

/** Removes an override so the default applies again. */
export async function resetSetting(key, { db = getDb() } = {}) {
  const { eq } = await import('drizzle-orm');
  await db.delete(settingsTable).where(eq(settingsTable.key, key));
  const { [key]: _removed, ...rest } = stored;
  stored = rest;
  rebuild();
  await notify(db, CHANNELS.settings, { key });
}

/** Test helper: override settings in memory only. */
export function __setSettingsForTests(overrides = {}) {
  stored = overrides;
  rebuild();
}
