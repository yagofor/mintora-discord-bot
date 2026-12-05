import { coverage } from '@mintora/i18n';
import { toCommandJSON, validateCommandJSON } from '../src/framework/command-json.js';
import { loadRegistry } from '../src/framework/registry.js';

/**
 * Dry boot without a token or database: loads every command / component
 * module, builds all command payloads and validates them.
 */
const registry = await loadRegistry();
let problems = 0;
for (const command of registry.commands.values()) {
  const body = toCommandJSON(command);
  for (const problem of validateCommandJSON(body)) {
    problems++;
    console.error(`✖ ${problem}`);
  }
}
const report = coverage();
console.log(`✔ ${registry.commands.size} commands, ${registry.handlers.size} component modules loaded`);
for (const [locale, entry] of Object.entries(report)) {
  console.log(`  ${locale.padEnd(5)} ${(entry.ratio * 100).toFixed(1)}% (${entry.present}/${entry.total})`);
}
if (problems) {
  console.error(`${problems} problem(s)`);
  process.exit(1);
}
process.exit(0);
