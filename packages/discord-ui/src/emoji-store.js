import { world } from '@mintora/core';
import { customEmojiCount, setCustomEmojis } from './emoji.js';

export const EMOJI_WORLD_KEY = 'emojis';

/** Loads the uploaded application emoji ids (written by the emoji sync) into this process. */
export async function loadCustomEmojis() {
  const stored = await world.getWorld(EMOJI_WORLD_KEY);
  const map = Object.fromEntries(
    Object.entries(stored?.emojis ?? {}).map(([name, entry]) => [name, entry.id]),
  );
  setCustomEmojis(map);
  return customEmojiCount();
}

let timer;

/** Keeps the emoji ids fresh in long running processes (picks up a sync done elsewhere). */
export function startCustomEmojiRefresh(intervalMs = 2 * 60_000) {
  if (timer) return;
  timer = setInterval(() => loadCustomEmojis().catch(() => {}), intervalMs);
  timer.unref?.();
}
