import { readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else if (entry.endsWith('.js') && !entry.startsWith('_')) files.push(full);
  }
  return files;
}

/**
 * Loads every command and component module from `src/commands` and
 * `src/components`.
 */
export async function loadRegistry() {
  const commands = new Map();
  const handlers = new Map();
  const hooks = { beforeCommand: [], beforeComponent: [], afterCommand: [], afterComponent: [] };

  for (const folder of ['commands', 'components']) {
    let files = [];
    try {
      files = walk(join(SRC, folder));
    } catch {
      continue;
    }
    for (const file of files) {
      const mod = (await import(pathToFileURL(file).href)).default;
      if (!mod) continue;
      const list = Array.isArray(mod) ? mod : [mod];
      for (const entry of list) {
        if (entry.kind === 'components') {
          if (handlers.has(entry.prefix)) throw new Error(`Duplicate component prefix: ${entry.prefix}`);
          handlers.set(entry.prefix, entry);
          continue;
        }
        if (commands.has(entry.name)) throw new Error(`Duplicate command: ${entry.name}`);
        commands.set(entry.name, entry);
        if (Object.keys(entry.components).length || Object.keys(entry.modals).length) {
          if (handlers.has(entry.prefix)) throw new Error(`Duplicate component prefix: ${entry.prefix}`);
          handlers.set(entry.prefix, entry);
        }
      }
    }
  }
  return {
    commands,
    handlers,
    hooks,
    beforeCommand: (fn) => hooks.beforeCommand.push(fn),
    beforeComponent: (fn) => hooks.beforeComponent.push(fn),
    afterCommand: (fn) => hooks.afterCommand.push(fn),
    afterComponent: (fn) => hooks.afterComponent.push(fn),
  };
}
