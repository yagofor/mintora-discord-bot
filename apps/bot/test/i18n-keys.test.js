import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadResources } from '@mintora/i18n';
import { describe, expect, it } from 'vitest';

/**
 * Static check: every literal translation key used in the code exists in the
 * English locale. (A missing key renders as its bare path, e.g.
 * "race.pool", which screen tests cannot tell apart from real text.)
 * Template keys (`casino:games.${game}`) are checked by their static prefix.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SOURCES = [
  'apps/bot/src',
  'apps/worker/src',
  'packages/core/src',
  'packages/discord-ui/src',
  'apps/web/app',
  'apps/web/lib',
  'apps/web/components',
];
const NAMESPACE_KEY = /^[a-z][a-zA-Z]*:[a-zA-Z0-9_.]+$/;

function walk(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return walk(full);
    return full.endsWith('.js') ? [full] : [];
  });
}

const en = loadResources().en;

function resolve(key) {
  const [namespace, path] = key.includes(':') ? key.split(/:(.+)/) : ['common', key];
  if (!path) return undefined;
  let node = en[namespace];
  for (const part of path.split('.')) {
    if (node === undefined || node === null) return undefined;
    node = node[part];
  }
  return node;
}

function exists(key) {
  const value = resolve(key);
  if (typeof value === 'string') return true;
  // pluralised keys (key_one / key_other)
  const [namespace, path] = key.split(/:(.+)/);
  if (!path) return false;
  const parent = resolve(`${namespace}:${path.split('.').slice(0, -1).join('.')}`) ?? en[namespace];
  const leaf = path.split('.').at(-1);
  return Boolean(parent && (parent[`${leaf}_one`] || parent[`${leaf}_other`]));
}

function collect() {
  const literal = new Map();
  const prefixes = new Map();
  const add = (map, key, file) => {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(relative(ROOT, file));
  };
  const patterns = [
    /\bt\(\s*'([^'\s]+)'/g, // t('ns:key') / ctx.t(...) / c.t(...)
    /\bt\(\s*"([^"\s]+)"/g,
    /new (?:AppError|ValidationError|NotFoundError|PermissionError|GuardError|LockedError|CooldownError)\(\s*'([^']+)'/g,
    /(?:headlineKey|titleKey|bodyKey|message):\s*'([a-z][a-zA-Z]*:[a-zA-Z0-9_.]+)'/g,
  ];
  for (const source of SOURCES) {
    for (const file of walk(join(ROOT, source))) {
      const code = readFileSync(file, 'utf8');
      for (const pattern of patterns) {
        for (const match of code.matchAll(pattern)) {
          let key = match[1];
          if (!key.includes(':')) key = key.replace(/^(\w+)\./, '$1:'); // 'errors.x' → 'errors:x'
          if (NAMESPACE_KEY.test(key)) add(literal, key, file);
        }
      }
      for (const match of code.matchAll(/\bt\(\s*`([a-z][a-zA-Z]*:[a-zA-Z0-9_.]*)\$\{/g)) {
        // `ns:group.${x}` → group "ns:group"; `ns:group.item_${x}` → partial last segment, check "ns:group"
        const raw = match[1];
        const group = raw.endsWith('.')
          ? raw.slice(0, -1)
          : raw.slice(0, Math.max(raw.indexOf(':') + 1, raw.lastIndexOf('.')));
        if (/^[a-z][a-zA-Z]*:[a-zA-Z0-9_.]+$/.test(group)) add(prefixes, group, file);
      }
    }
  }
  return { literal, prefixes };
}

describe('translation keys used in code', () => {
  const { literal, prefixes } = collect();

  it('finds a meaningful number of keys', () => {
    expect(literal.size).toBeGreaterThan(300);
  });

  it('every literal key exists in English', () => {
    const missing = [...literal.entries()]
      .filter(([key]) => !exists(key))
      .map(([key, files]) => `${key}  ← ${[...files].join(', ')}`);
    expect(missing).toEqual([]);
  });

  it('every template key prefix points to an existing group', () => {
    const missing = [...prefixes.entries()]
      .filter(([key]) => {
        const value = resolve(key);
        return !(value && typeof value === 'object');
      })
      .map(([key, files]) => `${key}.*  ← ${[...files].join(', ')}`);
    expect(missing).toEqual([]);
  });
});
