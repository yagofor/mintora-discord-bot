/**
 * Clickable command mentions (`</bank deposit:123>`). Discord renders them in
 * the reader's language, so help texts automatically show localized names.
 */
const ids = new Map();

export async function loadCommandIds(client) {
  const commands = await client.application.commands.fetch();
  for (const command of commands.values()) ids.set(command.name, command.id);
  return ids.size;
}

export function setCommandIds(map) {
  for (const [name, id] of Object.entries(map)) ids.set(name, id);
}

/**
 * @param {string} name top-level command name
 * @param {...string} path subcommand group / subcommand
 */
export function mention(name, ...path) {
  const full = [name, ...path].filter(Boolean).join(' ');
  const id = ids.get(name);
  return id ? `</${full}:${id}>` : `\`/${full}\``;
}
