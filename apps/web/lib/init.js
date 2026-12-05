import { getEnv } from '@mintora/config';
import { effects, items, monetary, notifier, settings } from '@mintora/core';
import { createNotifier, loadCustomEmojis, startCustomEmojiRefresh } from '@mintora/discord-ui';

let ready;

/**
 * Loads settings, the monetary snapshot, items and the Discord REST
 * notifier once per process. Called from request handlers only (never at
 * build time).
 */
export function ensureInit() {
  ready ??= (async () => {
    await settings.loadSettings();
    await settings.watchSettings().catch(() => {});
    await monetary.refreshMonetary().catch(() => {});
    monetary.startMonetaryRefresh();
    await effects.refreshEffects().catch(() => {});
    await items.loadItems().catch(() => {});
    await loadCustomEmojis().catch(() => {});
    startCustomEmojiRefresh();
    if (getEnv().DISCORD_TOKEN) notifier.setNotifier(createNotifier({ token: getEnv().DISCORD_TOKEN }));
  })().catch((error) => {
    ready = undefined;
    throw error;
  });
  return ready;
}
