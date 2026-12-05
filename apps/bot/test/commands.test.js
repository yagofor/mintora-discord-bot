import { FALLBACK_LOCALE, LOCALE_META, SUPPORTED_LOCALES } from '@mintora/i18n';
import { describe, expect, it } from 'vitest';
import { toCommandJSON, validateCommandJSON } from '../src/framework/command-json.js';
import { loadRegistry } from '../src/framework/registry.js';

/** Every Discord locale the bot ships a translation for (en-US / en-GB use the default strings). */
const DISCORD_LOCALES = SUPPORTED_LOCALES.filter((locale) => locale !== FALLBACK_LOCALE).flatMap(
  (locale) => LOCALE_META[locale].discord,
);

/** Fields of a command node that have no localization for one of the shipped languages. */
function missingLocalizations(body) {
  const missing = [];
  const visit = (node, where) => {
    for (const locale of DISCORD_LOCALES) {
      if (!node.name_localizations?.[locale]) missing.push(`${where}: name ${locale}`);
      if (body.type === 1 && !node.description_localizations?.[locale]) {
        missing.push(`${where}: description ${locale}`);
      }
      for (const choice of node.choices ?? []) {
        if (!choice.name_localizations?.[locale]) missing.push(`${where}: choice ${choice.value} ${locale}`);
      }
    }
    for (const child of node.options ?? []) visit(child, `${where} > ${child.name}`);
  };
  visit(body, body.name);
  return missing;
}

describe('slash commands', async () => {
  const registry = await loadRegistry();
  const commands = [...registry.commands.values()];
  const bodies = commands.map((command) => toCommandJSON(command));

  it('loads commands and component handlers', () => {
    expect(commands.length).toBeGreaterThan(0);
    expect(registry.handlers.size).toBeGreaterThan(0);
  });

  it.each(commands.map((command) => [command.name, command]))(
    '%s builds a valid, localized payload',
    (_name, command) => {
      const body = toCommandJSON(command);
      expect(validateCommandJSON(body)).toEqual([]);
      if (body.type === 1) {
        expect(body.description_localizations.tr, 'Turkish description').toBeTruthy();
      }
    },
  );

  it.each(bodies.map((body) => [body.name, body]))('%s is localized in every language', (_name, body) => {
    expect(missingLocalizations(body)).toEqual([]);
  });

  it('has a unique name per language', () => {
    const clashes = [];
    for (const type of [1, 2, 3]) {
      for (const locale of [null, ...DISCORD_LOCALES]) {
        const seen = new Map();
        for (const body of bodies.filter((entry) => entry.type === type)) {
          const name = (locale && body.name_localizations?.[locale]) || body.name;
          if (seen.has(name))
            clashes.push(`${locale ?? 'default'}: /${seen.get(name)} and /${body.name} → ${name}`);
          seen.set(name, body.name);
        }
      }
    }
    expect(clashes).toEqual([]);
  });

  it('stays below the global command limit', () => {
    const global = commands.filter((command) => command.scope !== 'support' && command.type === 1);
    expect(global.length).toBeLessThanOrEqual(100);
  });
});
