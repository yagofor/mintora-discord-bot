import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getEnv } from '@mintora/config';
import { world } from '@mintora/core';
import { REST, Routes } from 'discord.js';
import { EMOJI_MANIFEST } from './emoji-manifest.js';
import { EMOJI_WORLD_KEY, loadCustomEmojis } from './emoji-store.js';

export const EMOJI_ASSETS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'emojis');
const PREFIX = 'm_';

/**
 * Uploads the Mintora emoji set as Discord application emojis (usable by the
 * bot in every server without being added anywhere). Idempotent: unchanged
 * emojis are kept, changed artwork is replaced, emojis that left the set are
 * deleted. The resulting ids are stored in `world_state` for every process.
 * `force` replaces every emoji of the set, even ones this database has no
 * record of (e.g. a new install on an application that has older artwork).
 */
export async function syncApplicationEmojis({
  token = getEnv().DISCORD_TOKEN,
  applicationId = getEnv().DISCORD_CLIENT_ID,
  assetsDir = EMOJI_ASSETS_DIR,
  log = console,
  rest = new REST({ version: '10' }).setToken(token),
  force = false,
} = {}) {
  if (!token) throw new Error('DISCORD_TOKEN is required to sync emojis');
  const appId = applicationId || (await rest.get(Routes.currentApplication())).id;
  const remote = new Map();
  const list = await rest.get(Routes.applicationEmojis(appId));
  for (const item of list.items ?? list) remote.set(item.name, item);
  const stored = (await world.getWorld(EMOJI_WORLD_KEY))?.emojis ?? {};
  const next = {};
  const stats = { kept: 0, uploaded: 0, replaced: 0, deleted: 0, failed: 0 };

  for (const [name, { hash }] of Object.entries(EMOJI_MANIFEST.emojis)) {
    const existing = remote.get(name);
    const known = stored[name];
    try {
      if (existing && !force && (!known || known.hash === hash)) {
        next[name] = { id: existing.id, hash };
        stats.kept++;
        continue;
      }
      if (existing) {
        await rest.delete(Routes.applicationEmoji(appId, existing.id));
        stats.replaced++;
      }
      const image = `data:image/png;base64,${readFileSync(join(assetsDir, `${name}.png`)).toString('base64')}`;
      const created = await rest.post(Routes.applicationEmojis(appId), { body: { name, image } });
      next[name] = { id: created.id, hash };
      if (!existing) stats.uploaded++;
    } catch (error) {
      stats.failed++;
      if (known && existing) next[name] = known;
      log.warn?.({ err: error, emoji: name }, 'emoji upload failed');
    }
  }
  for (const [name, item] of remote) {
    if (!name.startsWith(PREFIX) || EMOJI_MANIFEST.emojis[name]) continue;
    await rest
      .delete(Routes.applicationEmoji(appId, item.id))
      .then(() => stats.deleted++)
      .catch(() => {});
  }
  await world.setWorld(EMOJI_WORLD_KEY, { emojis: next, syncedAt: new Date().toISOString() });
  await loadCustomEmojis();
  return stats;
}
