import { describe, expect, it } from 'vitest';
import {
  coverage,
  FALLBACK_LOCALE,
  flattenKeys,
  loadResources,
  STAFF_NAMESPACES,
  SUPPORTED_LOCALES,
} from '../src/index.js';

/**
 * Every translation must mirror English: no keys English does not have, the
 * same {{placeholders}} (a missing one silently drops a value, an unknown one
 * prints "{{name}}") and the same value types.
 */
const resources = loadResources();
const base = resources[FALLBACK_LOCALE];
const lookup = (tree, path) =>
  path.split('.').reduce((node, key) => (node == null ? undefined : node[key]), tree);
const placeholders = (text) =>
  [...new Set(String(text).match(/\{\{\s*[\w.]+\s*\}\}/g) ?? [])]
    .map((match) => match.replace(/\s/g, ''))
    .sort();

const others = SUPPORTED_LOCALES.filter((locale) => locale !== FALLBACK_LOCALE);
const playerCoverage = coverage();
const fullCoverage = coverage({ exclude: [] });

// Discord's rules for chat input names; context menu names (they contain a space) only have a length limit.
const COMMAND_NAME = /^[-_'\p{L}\p{N}\p{sc=Deva}\p{sc=Thai}]{1,32}$/u;

describe.each(others)('%s translations', (locale) => {
  const tree = resources[locale] ?? {};

  it('translates every player-facing key', () => {
    expect(playerCoverage[locale].missing).toEqual([]);
  });

  it('keeps command names and descriptions within Discord limits', () => {
    const problems = [];
    const commands = tree.commands ?? {};
    for (const key of flattenKeys(commands)) {
      const value = lookup(commands, key);
      if (typeof value !== 'string') continue;
      const contextMenu = /\s/.test(key.split('.')[0]);
      if (key.endsWith('.name')) {
        const valid = contextMenu ? value.length <= 32 : COMMAND_NAME.test(value.toLowerCase());
        // An invalid name is silently dropped from the payload, so the command would show in English.
        if (!valid) problems.push(`${key}: "${value}"`);
      } else if (value.length > 100) {
        problems.push(`${key}: ${value.length} characters (max 100)`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('only contains keys that exist in English', () => {
    const extra = [];
    for (const [namespace, values] of Object.entries(tree)) {
      if (!base[namespace]) {
        extra.push(`${namespace}:*`);
        continue;
      }
      for (const key of flattenKeys(values)) {
        if (lookup(base[namespace], key) === undefined) extra.push(`${namespace}:${key}`);
      }
    }
    expect(extra).toEqual([]);
  });

  it('keeps every placeholder and value type', () => {
    const problems = [];
    for (const [namespace, values] of Object.entries(tree)) {
      if (!base[namespace]) continue;
      for (const key of flattenKeys(values)) {
        const english = lookup(base[namespace], key);
        const translated = lookup(values, key);
        if (english === undefined) continue;
        if (typeof english !== typeof translated) {
          problems.push(`${namespace}:${key} type ${typeof translated} ≠ ${typeof english}`);
          continue;
        }
        if (typeof english !== 'string') continue;
        if (!translated.trim()) problems.push(`${namespace}:${key} is empty`);
        const want = placeholders(english).join(' ');
        const got = placeholders(translated).join(' ');
        if (want !== got) problems.push(`${namespace}:${key} placeholders [${got}] ≠ [${want}]`);
      }
    }
    expect(problems).toEqual([]);
  });

  // The staff panel is English/Turkish only.
  it.skipIf(locale === 'tr')('leaves staff-only namespaces untranslated', () => {
    for (const namespace of STAFF_NAMESPACES) expect(tree[namespace]).toBeUndefined();
  });

  it.runIf(locale === 'tr')('translates the staff panel too', () => {
    expect(fullCoverage[locale].missing).toEqual([]);
  });
});
