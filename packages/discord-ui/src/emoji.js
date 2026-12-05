import { brand } from '@mintora/config';
import { EMOJI_MANIFEST } from './emoji-manifest.js';

/**
 * Central emoji registry.
 *
 * Screens are written with plain Unicode emojis (so they work everywhere and
 * translators see real emojis). Every Unicode emoji the bot uses has a custom
 * Mintora emoji (see scripts/emojis). Once those are uploaded as application
 * emojis, `applyCustomEmojis()` — called by `view()` for every payload — swaps
 * them in: text gets `<:m_name:id>` markup, buttons and select options get
 * custom emoji objects. Without uploaded emojis nothing changes.
 */
const DEFAULTS = {
  coin: '🪙',
  wallet: '👛',
  bank: '🏦',
  networth: '💎',
  treasury: '🏛️',
  supply: '🖨️',
  cpi: '🛒',
  inflation: '🎈',
  rate: '📊',
  confidence: '🤝',
  gdp: '🏭',
  velocity: '🔁',
  gini: '⚖️',
  up: '📈',
  down: '📉',
  flat: '➖',
  energy: '⚡',
  level: '⭐',
  xp: '✨',
  prestige: '🌟',
  streak: '🔥',
  daily: '📅',
  gift: '🎁',
  success: '✅',
  error: '❌',
  warning: '⚠️',
  info: 'ℹ️',
  lock: '🔒',
  unlock: '🔓',
  clock: '⏳',
  job: '💼',
  tool: '🧰',
  market: '🏪',
  craft: '🛠️',
  contract: '📜',
  casino: '🎰',
  dice: '🎲',
  cards: '🃏',
  stocks: '💹',
  gold: '🥇',
  shop: '🛍️',
  inventory: '🎒',
  quest: '🎯',
  achievement: '🏅',
  season: '🎟️',
  leaderboard: '🏆',
  crime: '🦹',
  jail: '🚔',
  shield: '🛡️',
  business: '🏪',
  property: '🏠',
  pet: '🐾',
  auction: '🔨',
  trade: '🤝',
  ban: '⛔',
  admin: '🛠️',
  support: '🎫',
  event: '🎉',
  giveaway: '🎊',
  news: '📰',
  settings: '⚙️',
  language: '🌐',
  help: '📖',
  arrowLeft: '◀️',
  arrowRight: '▶️',
  first: '⏮️',
  last: '⏭️',
  refresh: '🔄',
  back: '↩️',
  close: '✖️',
  tax: '🧾',
  loan: '💳',
  deposit: '📥',
  withdraw: '📤',
  insurance: '☂️',
};

/** Emoji by key (Unicode; swapped for the custom version when a payload is built). */
export function emoji(key) {
  if (key === 'currency') return brand().currencyEmoji;
  return DEFAULTS[key] ?? '•';
}

export const E = new Proxy({}, { get: (_target, key) => emoji(String(key)) });

export const EMOJI_KEYS = Object.freeze(Object.keys(DEFAULTS));

/* ───────────────────────────── Custom emojis ───────────────────────────── */

const VS16 = '️';
let ids = new Map(); // discord emoji name → id
let lookup = new Map(); // unicode sequence → discord emoji name
let pattern = null;

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Installs the uploaded application emojis (`{ m_name: id }`). */
export function setCustomEmojis(map = {}) {
  ids = new Map(Object.entries(map).filter(([, id]) => Boolean(id)));
  lookup = new Map();
  for (const [char, name] of Object.entries(EMOJI_MANIFEST.chars)) {
    if (!ids.has(name)) continue;
    lookup.set(char, name);
    if (!char.endsWith(VS16) && [...char].length === 1) lookup.set(char + VS16, name);
  }
  const sequences = [...lookup.keys()].sort((a, b) => b.length - a.length).map(escapeRegex);
  pattern = sequences.length ? new RegExp(`${sequences.join('|')}|[▰▱]{3,}`, 'gu') : null;
}

export const customEmojiCount = () => ids.size;

const markup = (name) => `<:${name}:${ids.get(name)}>`;

/** Custom emoji markup for a manifest key (`currency`, `bar_l_on`…) or null. */
export function customEmoji(key) {
  const name = EMOJI_MANIFEST.keys[key];
  return name && ids.has(name) ? markup(name) : null;
}

const FIRST_EMOJI = /^(\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*)/u;

/**
 * CDN image of the custom version of an emoji (used as the card badge), or
 * null when that emoji is not uploaded.
 */
export function emojiImageUrl(value, size = 96) {
  const match = String(value ?? '').match(FIRST_EMOJI);
  const name = match && lookup.get(match[1]);
  return name ? `https://cdn.discordapp.com/emojis/${ids.get(name)}.png?size=${size}&quality=lossless` : null;
}

/** ▰▰▰▱▱ → custom progress bar pieces (left cap, middle, right cap). */
function customBar(run) {
  const cells = [...run];
  const pieces = ['bar_l', 'bar_m', 'bar_r'].map((part) => [
    customEmoji(`${part}_on`),
    customEmoji(`${part}_off`),
  ]);
  if (pieces.some(([on, off]) => !on || !off)) return run;
  return cells
    .map((cell, index) => {
      const part = index === 0 ? 0 : index === cells.length - 1 ? 2 : 1;
      return pieces[part][cell === '▰' ? 0 : 1];
    })
    .join('');
}

const swap = (text) =>
  text.replace(pattern, (match) => {
    if (match[0] === '▰' || match[0] === '▱') return customBar(match);
    const name = lookup.get(match);
    return name ? markup(name) : match;
  });

/** Inline code and code blocks: custom emoji markup would show as raw `<:name:id>` text there. */
const CODE = /(```[\s\S]*?```|`[^`\n]+`)/;

/** Replaces Unicode emojis (and ▰▱ progress bars) with custom emoji markup, outside code. */
export function richText(content) {
  if (!pattern || !content) return content;
  if (!content.includes('`')) return swap(content);
  return content
    .split(CODE)
    .map((part, index) => (index % 2 ? part : swap(part)))
    .join('');
}

/** Button / select emoji: `{ id, name }` for an uploaded custom emoji, otherwise the Unicode emoji. */
export function componentEmoji(keyOrChar) {
  const char = DEFAULTS[keyOrChar] ?? keyOrChar;
  const name = lookup.get(char);
  return name ? { id: ids.get(name), name } : char;
}

const LEADING_EMOJI = /^(\p{Extended_Pictographic}️?(?:‍\p{Extended_Pictographic}️?)*)\s+(.+)$/u;

function customizeEmojiField(data) {
  if (data.emoji?.name && !data.emoji.id) {
    const name = lookup.get(data.emoji.name);
    if (name) data.emoji = { id: ids.get(name), name, animated: false };
    return;
  }
  if (!data.emoji && typeof data.label === 'string') {
    // "🎲 Roll" → custom 🎲 as the component emoji + "Roll" as the label
    const match = data.label.match(LEADING_EMOJI);
    const name = match && lookup.get(match[1]);
    if (name) {
      data.emoji = { id: ids.get(name), name, animated: false };
      data.label = match[2];
    }
  }
}

const TEXT_LIMIT = 4000;
const MESSAGE_TYPES = { actionRow: 1, button: 2, select: 3, section: 9, text: 10, container: 17 };

/**
 * Swaps Unicode emojis for custom ones in a list of Components V2 builders
 * (or plain component objects). Keeps the message under Discord's 4000
 * character limit by reverting the biggest replacements when needed.
 */
export function applyCustomEmojis(components) {
  if (!pattern) return components;
  const texts = [];
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    const data = node.data ?? node;
    const type = data.type;
    if (type === MESSAGE_TYPES.text && typeof data.content === 'string') {
      const original = data.content;
      const replaced = richText(original);
      data.content = replaced;
      texts.push({ data, original, replaced });
      return;
    }
    if (type === MESSAGE_TYPES.button) return customizeEmojiField(data);
    if (type === MESSAGE_TYPES.select) {
      for (const option of node.options ?? data.options ?? []) customizeEmojiField(option.data ?? option);
      return;
    }
    for (const child of node.components ?? data.components ?? []) visit(child);
    if (type === MESSAGE_TYPES.section) visit(node.accessory ?? data.accessory);
  };
  for (const component of components) visit(component);
  let total = texts.reduce((sum, entry) => sum + entry.replaced.length, 0);
  if (total > TEXT_LIMIT) {
    const byGrowth = texts
      .filter((entry) => entry.replaced !== entry.original)
      .sort((a, b) => b.replaced.length - b.original.length - (a.replaced.length - a.original.length));
    for (const entry of byGrowth) {
      if (total <= TEXT_LIMIT) break;
      total -= entry.replaced.length - entry.original.length;
      entry.data.content = entry.original;
    }
  }
  return components;
}

/** Back-compat alias (older code passed a `{ key: '<:name:id>' }` map). */
export function setApplicationEmojis(map) {
  const parsed = {};
  for (const value of Object.values(map ?? {})) {
    const match = String(value).match(/^<a?:(\w+):(\d+)>$/);
    if (match) parsed[match[1]] = match[2];
  }
  setCustomEmojis(parsed);
}
