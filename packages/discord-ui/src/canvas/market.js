import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadImage } from '@napi-rs/canvas';
import { EMOJI_MANIFEST } from '../emoji-manifest.js';
import { FONT, makeCanvas, roundRect, THEME, toPng } from './base.js';

const EMOJI_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'emojis');
const VS16 = '️';
const images = new Map();

/** PNG of the Mintora emoji for a Unicode emoji (or null). */
export function emojiAssetPath(char) {
  const value = String(char ?? '');
  const name =
    EMOJI_MANIFEST.chars[value] ??
    EMOJI_MANIFEST.chars[value.replaceAll(VS16, '')] ??
    EMOJI_MANIFEST.chars[value + VS16];
  const file = name ? join(EMOJI_DIR, `${name}.png`) : null;
  return file && existsSync(file) ? file : null;
}

async function emojiImage(char) {
  const file =
    char === 'coin' ? join(EMOJI_DIR, `${EMOJI_MANIFEST.keys.currency}.png`) : emojiAssetPath(char);
  if (!file) return null;
  if (!images.has(file)) images.set(file, await loadImage(file).catch(() => null));
  return images.get(file);
}

function fit(ctx, text, maxWidth) {
  let value = String(text);
  if (ctx.measureText(value).width <= maxWidth) return value;
  while (value.length > 1 && ctx.measureText(`${value}…`).width > maxWidth) value = value.slice(0, -1);
  return `${value}…`;
}

function sparkline(ctx, points, box, color) {
  if (points.length < 2) {
    ctx.strokeStyle = THEME.grid;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(box.x, box.y + box.h / 2);
    ctx.lineTo(box.x + box.w, box.y + box.h / 2);
    ctx.stroke();
    return;
  }
  let min = Math.min(...points);
  let max = Math.max(...points);
  // a band of at least ±4 % around the prices, so a 1 % move looks like 1 % and not a cliff
  const floor = Math.max(Math.abs(max) * 0.08, 1e-6);
  if (max - min < floor) {
    const mid = (max + min) / 2;
    min = mid - floor / 2;
    max = mid + floor / 2;
  }
  const sx = (i) => box.x + (i / (points.length - 1)) * box.w;
  const sy = (v) => box.y + box.h - ((v - min) / (max - min)) * box.h;
  const gradient = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
  gradient.addColorStop(0, `${color}55`);
  gradient.addColorStop(1, `${color}00`);
  ctx.beginPath();
  const trace = () => {
    for (const [i, v] of points.entries()) {
      if (i) ctx.lineTo(sx(i), sy(v));
      else ctx.moveTo(sx(i), sy(v));
    }
  };
  trace();
  ctx.lineTo(box.x + box.w, box.y + box.h);
  ctx.lineTo(box.x, box.y + box.h);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.beginPath();
  trace();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sx(points.length - 1), sy(points[points.length - 1]), 4, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

/**
 * Market / stock board: a grid of price tiles (icon, name, price, 24h change,
 * sparkline, stock/subtitle and what the member owns).
 * @param {{ tiles: { emoji: string, name: string, price: string, change: number, points: number[],
 *   stock?: string, sub?: string, owned?: string, highlight?: boolean, halted?: boolean,
 *   borderColor?: string }[], columns?: number, title?: string, subtitle?: string }} options
 */
export async function marketBoardImage({ tiles, columns = 3, title, subtitle }) {
  const tileW = 372;
  const tileH = 150;
  const gap = 14;
  const header = title ? 70 : 0;
  const rows = Math.max(1, Math.ceil(tiles.length / columns));
  const width = columns * tileW + (columns + 1) * gap;
  const height = header + rows * tileH + (rows + 1) * gap;
  const { canvas, ctx } = makeCanvas(width, height);
  ctx.fillStyle = THEME.background;
  roundRect(ctx, 0, 0, width, height, 26);
  ctx.fill();

  if (title) {
    ctx.fillStyle = THEME.text;
    ctx.font = `800 28px ${FONT}`;
    ctx.fillText(title, gap + 8, 46);
    if (subtitle) {
      ctx.textAlign = 'right';
      ctx.fillStyle = THEME.muted;
      ctx.font = `600 17px ${FONT}`;
      ctx.fillText(subtitle, width - gap - 8, 44);
      ctx.textAlign = 'left';
    }
  }

  const coin = await emojiImage('coin');
  for (const [index, tile] of tiles.entries()) {
    const x = gap + (index % columns) * (tileW + gap);
    const y = header + gap + Math.floor(index / columns) * (tileH + gap);
    ctx.fillStyle = THEME.panel;
    roundRect(ctx, x, y, tileW, tileH, 18);
    ctx.fill();
    const borderColor =
      tile.borderColor ??
      (tile.halted ? 'rgba(245,158,11,0.85)' : tile.highlight ? 'rgba(62,180,137,0.75)' : null);
    if (borderColor) {
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 2;
      roundRect(ctx, x + 1, y + 1, tileW - 2, tileH - 2, 17);
      ctx.stroke();
    }

    const icon = await emojiImage(tile.emoji);
    if (icon) ctx.drawImage(icon, x + 14, y + 14, 52, 52);

    const up = tile.change > 0.0005;
    const down = tile.change < -0.0005;
    const color = up ? THEME.up : down ? THEME.down : '#8a93a3';

    // change pill
    const pill = `${up ? '▲' : down ? '▼' : '•'} ${(Math.abs(tile.change) * 100).toFixed(1)}%`;
    ctx.font = `700 15px ${FONT}`;
    const pillW = ctx.measureText(pill).width + 20;
    ctx.fillStyle = `${color}26`;
    roundRect(ctx, x + tileW - pillW - 14, y + 16, pillW, 26, 13);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillText(pill, x + tileW - pillW - 4, y + 34);

    ctx.fillStyle = THEME.text;
    ctx.font = `700 20px ${FONT}`;
    ctx.fillText(fit(ctx, tile.name, tileW - 96 - pillW), x + 76, y + 36);

    const subText = tile.sub ?? tile.stock ?? '';
    let ownW = 0;
    if (tile.owned) {
      ctx.font = `700 13px ${FONT}`;
      ownW = ctx.measureText(tile.owned).width + 16;
    }
    const subMaxW = tile.owned ? Math.max(40, tileW - 90 - ownW - 8) : tileW - 90;
    ctx.fillStyle = tile.halted ? '#f59e0b' : THEME.muted;
    ctx.font = `500 14px ${FONT}`;
    const fittedSub = fit(ctx, subText, subMaxW);
    ctx.fillText(fittedSub, x + 76, y + 58);

    if (tile.owned) {
      const subW = ctx.measureText(fittedSub).width;
      ctx.font = `700 13px ${FONT}`;
      ctx.fillStyle = 'rgba(62,180,137,0.2)';
      roundRect(ctx, x + 76 + subW + 8, y + 44, ownW, 20, 10);
      ctx.fill();
      ctx.fillStyle = '#7fe8c0';
      ctx.fillText(tile.owned, x + 76 + subW + 16, y + 58);
    }

    if (coin) ctx.drawImage(coin, x + 14, y + 92, 30, 30);
    ctx.fillStyle = THEME.text;
    ctx.font = `800 26px ${FONT}`;
    ctx.fillText(fit(ctx, tile.price, 150), x + 50, y + 117);

    sparkline(ctx, tile.points ?? [], { x: x + 206, y: y + 74, w: tileW - 222, h: 56 }, color);
  }
  return toPng(canvas);
}

export const boardGridImage = marketBoardImage;
