import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT_DIR } from '@mintora/config';
import i18next from 'i18next';

/**
 * Locale files live next to this package. When a bundler (the Next.js panel)
 * moves this module, fall back to the monorepo root.
 */
function localesDir() {
  const local = join(dirname(fileURLToPath(import.meta.url)), '..', 'locales');
  if (existsSync(/*turbopackIgnore: true*/ local)) return local;
  return join(/*turbopackIgnore: true*/ ROOT_DIR, 'packages', 'i18n', 'locales');
}

export const LOCALES_DIR = localesDir();

/** Languages with full translations. The first one is the fallback. */
export const SUPPORTED_LOCALES = Object.freeze(['en', 'tr', 'de', 'es', 'fr', 'pt-BR', 'ru']);
export const FALLBACK_LOCALE = 'en';

export const LOCALE_META = Object.freeze({
  en: { name: 'English', native: 'English', flag: '🇬🇧', intl: 'en-US', discord: ['en-US', 'en-GB'] },
  tr: { name: 'Turkish', native: 'Türkçe', flag: '🇹🇷', intl: 'tr-TR', discord: ['tr'] },
  de: { name: 'German', native: 'Deutsch', flag: '🇩🇪', intl: 'de-DE', discord: ['de'] },
  es: { name: 'Spanish', native: 'Español', flag: '🇪🇸', intl: 'es-ES', discord: ['es-ES', 'es-419'] },
  fr: { name: 'French', native: 'Français', flag: '🇫🇷', intl: 'fr-FR', discord: ['fr'] },
  'pt-BR': { name: 'Portuguese', native: 'Português (BR)', flag: '🇧🇷', intl: 'pt-BR', discord: ['pt-BR'] },
  ru: { name: 'Russian', native: 'Русский', flag: '🇷🇺', intl: 'ru-RU', discord: ['ru'] },
});

/** Discord locale (interaction.locale) → supported language. */
export function fromDiscordLocale(discordLocale) {
  if (!discordLocale) return FALLBACK_LOCALE;
  if (SUPPORTED_LOCALES.includes(discordLocale)) return discordLocale;
  const lower = discordLocale.toLowerCase();
  if (lower.startsWith('pt')) return 'pt-BR';
  const base = lower.split('-')[0];
  return SUPPORTED_LOCALES.includes(base) ? base : FALLBACK_LOCALE;
}

/** Normalizes any input (user setting, guild setting, Discord locale) to a supported language. */
export function normalizeLocale(locale) {
  if (!locale) return FALLBACK_LOCALE;
  if (SUPPORTED_LOCALES.includes(locale)) return locale;
  return fromDiscordLocale(locale);
}

export const intlLocale = (locale) => LOCALE_META[normalizeLocale(locale)]?.intl ?? 'en-US';

/* ───────────────────────────── Resources ───────────────────────────── */

export function loadResources(dir = LOCALES_DIR) {
  const resources = {};
  if (!existsSync(/*turbopackIgnore: true*/ dir)) return resources;
  for (const locale of readdirSync(/*turbopackIgnore: true*/ dir)) {
    const localeDir = join(dir, locale);
    if (!existsSync(localeDir)) continue;
    resources[locale] = {};
    for (const entry of readdirSync(localeDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        // locales/<lang>/<namespace>/*.json are merged into one namespace
        const merged = {};
        for (const file of readdirSync(join(localeDir, entry.name)).sort()) {
          if (!file.endsWith('.json')) continue;
          Object.assign(merged, JSON.parse(readFileSync(join(localeDir, entry.name, file), 'utf8')));
        }
        resources[locale][entry.name] = { ...(resources[locale][entry.name] ?? {}), ...merged };
        continue;
      }
      if (!entry.name.endsWith('.json')) continue;
      const namespace = entry.name.slice(0, -5);
      resources[locale][namespace] = {
        ...(resources[locale][namespace] ?? {}),
        ...JSON.parse(readFileSync(join(localeDir, entry.name), 'utf8')),
      };
    }
  }
  return resources;
}

export const NAMESPACES = Object.freeze(Object.keys(loadResources()[FALLBACK_LOCALE] ?? { common: {} }));

const instance = i18next.createInstance();
instance.init({
  resources: loadResources(),
  lng: FALLBACK_LOCALE,
  fallbackLng: FALLBACK_LOCALE,
  supportedLngs: SUPPORTED_LOCALES,
  ns: NAMESPACES,
  defaultNS: 'common',
  fallbackNS: 'common',
  // Explicit separators switch off i18next's "natural language" guess, which
  // ignores ":" and "." in keys with spaces (e.g. the "View profile" menu).
  nsSeparator: ':',
  keySeparator: '.',
  initImmediate: false,
  returnNull: false,
  returnEmptyString: false,
  interpolation: { escapeValue: false },
  showSupportNotice: false,
});

export const i18n = instance;

/**
 * Translate. Keys are `namespace:path.to.key`.
 * @param {string} locale
 * @param {string} key
 * @param {Record<string, unknown>} [vars]
 */
export function t(locale, key, vars) {
  return instance.t(key, { lng: normalizeLocale(locale), ...vars });
}

/** Translator bound to a language. */
export function translator(locale) {
  const lng = normalizeLocale(locale);
  const fn = (key, vars) => instance.t(key, { lng, ...vars });
  fn.locale = lng;
  fn.exists = (key) => instance.exists(key, { lng, fallbackLng: false });
  fn.raw = (key) => instance.t(key, { lng, returnObjects: true });
  return fn;
}

/** True when the key exists for the language (no fallback). */
export const hasKey = (locale, key) =>
  instance.exists(key, { lng: normalizeLocale(locale), fallbackLng: false });

/** Returns the translation object (arrays / nested objects) for a key. */
export const tObject = (locale, key) =>
  instance.t(key, { lng: normalizeLocale(locale), returnObjects: true });

/* ───────────────────────────── Discord command localization ───────────────────────────── */

/**
 * Builds `{ "tr": "...", "de": "..." }` maps for application command fields.
 * The English value is the default, so only other locales are included.
 */
export function discordLocalizations(key, { fallbackToDefault = false } = {}) {
  const map = {};
  for (const locale of SUPPORTED_LOCALES) {
    if (locale === FALLBACK_LOCALE) continue;
    if (!hasKey(locale, key) && !fallbackToDefault) continue;
    const value = instance.t(key, { lng: locale });
    if (!value || value === key) continue;
    for (const discordLocale of LOCALE_META[locale].discord) map[discordLocale] = value;
  }
  return map;
}

/** Flat list of all keys for a namespace (used by translation coverage tests and the panel). */
export function flattenKeys(object, prefix = '') {
  const keys = [];
  for (const [key, value] of Object.entries(object ?? {})) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) keys.push(...flattenKeys(value, path));
    else keys.push(path);
  }
  return keys;
}

/**
 * Namespaces that are not player facing: the staff panel is English/Turkish
 * only, so it is left out of the bot's translation coverage.
 */
export const STAFF_NAMESPACES = Object.freeze(['panel']);

/** Translation coverage per locale relative to the fallback language. */
export function coverage({ exclude = STAFF_NAMESPACES } = {}) {
  const resources = loadResources();
  const base = resources[FALLBACK_LOCALE] ?? {};
  const report = {};
  for (const locale of SUPPORTED_LOCALES) {
    let total = 0;
    let present = 0;
    const missing = [];
    for (const [namespace, tree] of Object.entries(base)) {
      if (exclude.includes(namespace)) continue;
      const localeTree = resources[locale]?.[namespace] ?? {};
      const localeKeys = new Set(flattenKeys(localeTree));
      for (const key of flattenKeys(tree)) {
        total++;
        if (localeKeys.has(key)) present++;
        else missing.push(`${namespace}:${key}`);
      }
    }
    report[locale] = { total, present, ratio: total ? present / total : 1, missing };
  }
  return report;
}
