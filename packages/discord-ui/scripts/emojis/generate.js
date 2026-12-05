/**
 * Renders the Mintora emoji set to 128×128 PNGs and writes the manifest the
 * runtime uses to swap Unicode emojis for the uploaded application emojis.
 * Also renders the brand assets (coin logo, bot avatar, web icons).
 *
 *   node scripts/emojis/generate.js [--preview <file.png>]
 *
 * Style ("Mint"): no tiles — full-bleed, full-colour art that stays legible at
 * Discord's 22 px inline size on both themes.
 *  - objects, food, animals, places: Fluent Emoji colour artwork (MIT)
 *  - system symbols (✅ ❌ ⚠️ ℹ️ arrows, media keys…): hand-drawn "Mint UI" badges
 *  - currency, status orbs, grid tiles, card suits, progress bar, flags:
 *    original Mintora artwork (see art.js)
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { ensureFonts } from '../../src/canvas/base.js';
import {
  BADGES,
  badge,
  bar,
  blackHeart,
  CARD_SUIT_KINDS,
  cardBack,
  drawCoin,
  flag,
  gridTile,
  ORBS,
  orb,
  playingCard,
  SUITS,
  suitCard,
  TILES,
} from './art.js';
import { renderBrand } from './brand.js';
import { EMOJI_SET, EXTRA_EMOJIS } from './set.js';

const require = createRequire(import.meta.url);
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const OUT = join(ROOT, 'assets', 'emojis');
const MANIFEST = join(ROOT, 'src', 'emoji-manifest.js');
const SIZE = 128;
const GLYPHS = JSON.parse(readFileSync(require.resolve('@iconify-json/fluent-emoji/icons.json'), 'utf8'));

/** Fluent glyphs that are (near) black and vanish on Discord's dark theme. */
const HALO = new Set(['hole', 'sunglasses', 'bomb', 'joker', 'person-in-suit-levitating']);

/** Fluent glyphs drawn as black silhouettes: re-tinted in a brand gradient. */
const TINT = {
  'bust-in-silhouette': ['#a9b4ff', '#5560e0'],
  'busts-in-silhouette': ['#a9b4ff', '#5560e0'],
  'speaking-head': ['#9fd0ff', '#3a78e0'],
};

function glyphSvg(name) {
  const icon = GLYPHS.icons[name] ?? GLYPHS.icons[GLYPHS.aliases?.[name]?.parent];
  if (!icon) throw new Error(`Unknown glyph ${name}`);
  const width = icon.width ?? GLYPHS.width ?? 32;
  const height = icon.height ?? GLYPHS.height ?? 32;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 ${width} ${height}">${icon.body}</svg>`;
}

/** Full-colour artwork with a soft contact shadow (and a light halo for dark glyphs). */
async function drawGlyph(g, name) {
  let image = await loadImage(Buffer.from(glyphSvg(name)));
  const box = 118;
  const offset = (SIZE - box) / 2;
  if (TINT[name]) {
    const layer = createCanvas(SIZE, SIZE);
    const l = layer.getContext('2d');
    l.drawImage(image, offset, offset, box, box);
    l.globalCompositeOperation = 'source-atop';
    const tint = l.createLinearGradient(0, offset, 0, offset + box);
    tint.addColorStop(0, TINT[name][0]);
    tint.addColorStop(1, TINT[name][1]);
    l.fillStyle = tint;
    l.fillRect(0, 0, SIZE, SIZE);
    l.fillStyle = 'rgba(255,255,255,0.22)';
    l.fillRect(0, 0, SIZE, 52);
    image = layer;
    g.save();
    g.shadowColor = 'rgba(6,18,14,0.3)';
    g.shadowBlur = 4;
    g.shadowOffsetY = 2;
    g.drawImage(image, 0, -1);
    g.restore();
    return;
  }
  if (HALO.has(name)) {
    g.save();
    g.shadowColor = 'rgba(214,226,240,0.85)';
    g.shadowBlur = 6;
    g.drawImage(image, offset, offset, box, box);
    g.restore();
  }
  g.save();
  g.shadowColor = 'rgba(6,18,14,0.3)';
  g.shadowBlur = 4;
  g.shadowOffsetY = 2;
  g.drawImage(image, offset, offset - 1, box, box);
  g.restore();
}

/* ───────────── generation ───────────── */

const discordName = (name) =>
  `m_${name
    .replace(/[^a-z0-9]+/gi, '_')
    .replace(/^_|_$/g, '')
    .toLowerCase()}`.slice(0, 32);

async function render(entry) {
  const canvas = createCanvas(SIZE, SIZE);
  const g = canvas.getContext('2d');
  if (entry.special === 'coin') drawCoin(g, 64, 60, 57);
  else if (entry.special === 'bar') bar(g, entry.part, entry.on);
  else if (entry.special === 'card_back') cardBack(g);
  else if (entry.special === 'card') {
    const [, kind, color] = CARD_SUIT_KINDS.find(([suit]) => suit === entry.suit);
    playingCard(g, entry.rank, kind, color);
  } else if (entry.flag) flag(g, entry.flag);
  else if (ORBS[entry.name]) orb(g, ORBS[entry.name]);
  else if (TILES[entry.name]) gridTile(g, TILES[entry.name]);
  else if (SUITS[entry.glyph]) suitCard(g, SUITS[entry.glyph]);
  else if (BADGES[entry.glyph]) badge(g, BADGES[entry.glyph]);
  else if (entry.glyph === 'black-heart') blackHeart(g);
  else await drawGlyph(g, entry.glyph);
  return canvas.toBuffer('image/png');
}

async function main() {
  ensureFonts();
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const chars = {};
  const keys = {};
  const emojis = {};
  const rendered = [];
  for (const entry of [...EMOJI_SET, ...EXTRA_EMOJIS]) {
    const name = discordName(entry.name);
    if (!emojis[name]) {
      const png = await render(entry);
      writeFileSync(join(OUT, `${name}.png`), png);
      emojis[name] = { hash: createHash('sha256').update(png).digest('hex').slice(0, 16) };
      rendered.push({ name, png, char: entry.char ?? entry.key });
    }
    if (entry.char) chars[entry.char] = name;
    if (entry.key) keys[entry.key] = name;
  }
  const source = `/* Generated by scripts/emojis/generate.js — do not edit by hand. */
export const EMOJI_MANIFEST = ${JSON.stringify({ chars, keys, emojis }, null, 2)};
`;
  writeFileSync(MANIFEST, source);
  try {
    execFileSync('biome', ['format', '--write', MANIFEST], { cwd: join(ROOT, '..', '..'), stdio: 'ignore' });
  } catch {
    console.warn('! biome not found — run `pnpm format` before committing');
  }
  console.log(`✔ ${Object.keys(emojis).length} emojis → ${OUT}`);

  await renderBrand();

  const previewIndex = process.argv.indexOf('--preview');
  if (previewIndex > 0) await preview(process.argv[previewIndex + 1], rendered);
}

/** Contact sheet on Discord's dark and light backgrounds. */
async function preview(file, rendered) {
  const columns = 24;
  const cell = 56;
  const rows = Math.ceil(rendered.length / columns);
  const height = rows * cell + 24;
  const canvas = createCanvas(columns * cell + 24, height * 2);
  const g = canvas.getContext('2d');
  for (const [index, background] of ['#313338', '#ffffff'].entries()) {
    g.fillStyle = background;
    g.fillRect(0, index * height, canvas.width, height);
    for (const [i, item] of rendered.entries()) {
      const image = await loadImage(item.png);
      g.drawImage(
        image,
        12 + (i % columns) * cell + 4,
        index * height + 12 + Math.floor(i / columns) * cell + 4,
        48,
        48,
      );
    }
  }
  writeFileSync(file, canvas.toBuffer('image/png'));
  console.log(`✔ preview → ${file}`);
}

await main();
