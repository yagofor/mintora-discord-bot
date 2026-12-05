import { getEnv, requireEnv } from '@mintora/config';
import { REST, Routes } from 'discord.js';
import { toCommandJSON, validateCommandJSON } from '../src/framework/command-json.js';
import { loadRegistry } from '../src/framework/registry.js';

/**
 * Registers slash commands.
 *   pnpm commands:deploy          → global commands + support-server commands
 *   pnpm commands:deploy --dry    → validate and print, send nothing
 *   pnpm commands:deploy --guild <id> → register global commands to one guild (instant, for testing)
 */
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const guildIndex = args.indexOf('--guild');
const testGuild = guildIndex >= 0 ? args[guildIndex + 1] : null;

const registry = await loadRegistry();
const all = [...registry.commands.values()];
const globalBodies = all.filter((command) => command.scope !== 'support').map(toCommandJSON);
const supportBodies = all.filter((command) => command.scope === 'support').map(toCommandJSON);

let problems = 0;
for (const body of [...globalBodies, ...supportBodies]) {
  for (const problem of validateCommandJSON(body)) {
    problems++;
    console.error(`✖ ${problem}`);
  }
}
if (problems) {
  console.error(`${problems} problem(s) found — nothing was deployed.`);
  process.exit(1);
}
console.log(`✔ ${globalBodies.length} global and ${supportBodies.length} support-server commands are valid`);
if (dry) process.exit(0);

requireEnv('DISCORD_TOKEN', 'DISCORD_CLIENT_ID');
const env = getEnv();
const rest = new REST({ version: '10' }).setToken(env.DISCORD_TOKEN);

if (testGuild) {
  await rest.put(Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, testGuild), {
    body: [...globalBodies, ...supportBodies],
  });
  console.log(`✔ registered ${globalBodies.length + supportBodies.length} commands to guild ${testGuild}`);
} else {
  await rest.put(Routes.applicationCommands(env.DISCORD_CLIENT_ID), { body: globalBodies });
  console.log(
    `✔ registered ${globalBodies.length} global commands (may take up to an hour to appear everywhere)`,
  );
  if (env.SUPPORT_GUILD_ID) {
    await rest.put(Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.SUPPORT_GUILD_ID), {
      body: supportBodies,
    });
    console.log(`✔ registered ${supportBodies.length} staff commands to the support server`);
  }
}
