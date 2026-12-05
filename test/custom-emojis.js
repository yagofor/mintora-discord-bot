/**
 * Optional setup (MINTORA_TEST_CUSTOM_EMOJIS=1): every test runs as if the
 * whole custom emoji set were uploaded, so screen tests prove that badges and
 * emoji markup keep every message within Discord's limits.
 */

import { setCustomEmojis } from '../packages/discord-ui/src/emoji.js';
import { EMOJI_MANIFEST } from '../packages/discord-ui/src/emoji-manifest.js';

if (process.env.MINTORA_TEST_CUSTOM_EMOJIS === '1') {
  let next = 100000000000000000n;
  setCustomEmojis(
    Object.fromEntries(Object.keys(EMOJI_MANIFEST.emojis).map((name) => [name, String(next++)])),
  );
}
