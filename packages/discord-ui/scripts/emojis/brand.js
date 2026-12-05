/**
 * Brand assets rendered from the same artwork as the emoji set:
 *
 *   packages/discord-ui/assets/brand/coin-512.png   currency logo (transparent)
 *   packages/discord-ui/assets/brand/coin-1024.png  currency logo, large
 *   packages/discord-ui/assets/brand/avatar.png     bot profile picture (1024²): the "peaks" M mark
 *   packages/discord-ui/assets/brand/banner.png     bot profile banner (1360×480): wordmark + rising chart
 *   apps/web/app/icon.png, apple-icon.png           site favicons (Next.js): the mark on the dark tile
 *   apps/web/app/opengraph-image.png, twitter-image  link previews (1200×630)
 *   apps/web/public/brand/logo.png                  site/panel logo (mark, transparent)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import { ensureFonts } from '../../src/canvas/base.js';
import { drawCoin } from './art.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = join(HERE, '..', '..');
const REPO = join(PACKAGE, '..', '..');
const BRAND = join(PACKAGE, 'assets', 'brand');
const WEB = join(REPO, 'apps', 'web');

function write(file, canvas) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, canvas.toBuffer('image/png'));
}

function coinImage(size, { detail = size >= 160 } = {}) {
  const canvas = createCanvas(size, size);
  const g = canvas.getContext('2d');
  const r = size * 0.45;
  drawCoin(g, size / 2, size / 2 - size * 0.015, r, { detail });
  return canvas;
}

/* ── Profile art: flat, modern "peaks" monogram (two overlapping Λ = M and a rising chart) ── */

function profileBackground(g, w, h, cx, cy) {
  const base = g.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, '#0a1a15');
  base.addColorStop(1, '#040907');
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  const glow = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.55);
  glow.addColorStop(0, 'rgba(52,211,153,0.22)');
  glow.addColorStop(1, 'rgba(52,211,153,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);
}

/** Two overlapping peaks; the overlap lights up. s = height of the mark. */
function peaksMark(g, cx, cy, s, { glow = true } = {}) {
  const half = s * 0.42,
    t = s * 0.2,
    dx = s * 0.25;
  const top = cy - s / 2 + t / 2,
    bottom = cy + s / 2 - t / 2;
  const peak = (px) => {
    g.beginPath();
    g.moveTo(px - half, bottom);
    g.lineTo(px, top);
    g.lineTo(px + half, bottom);
    g.stroke();
  };
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = t;
  if (glow) {
    g.shadowColor = 'rgba(52,211,153,0.55)';
    g.shadowBlur = s * 0.12;
  }
  const left = g.createLinearGradient(cx - dx - half, bottom, cx - dx + half, top);
  left.addColorStop(0, '#0f8f63');
  left.addColorStop(1, '#34d399');
  const right = g.createLinearGradient(cx + dx - half, bottom, cx + dx + half, top);
  right.addColorStop(0, '#6ee7b7');
  right.addColorStop(1, '#d1fae5');
  g.strokeStyle = left;
  peak(cx - dx);
  g.shadowBlur = 0;
  g.globalAlpha *= 0.92;
  g.strokeStyle = right;
  peak(cx + dx);
  g.restore();
}

function chart(ctx, x0, x1, yBase, yTop) {
  let g = ctx;
  const pts = [];
  const n = 9;
  const shape = [0.05, 0.12, 0.08, 0.26, 0.22, 0.42, 0.38, 0.66, 1];
  for (let i = 0; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / (n - 1), yBase - (yBase - yTop) * shape[i]]);
  const path = () => {
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      const [px, py] = pts[i - 1],
        [x, y] = pts[i],
        mx = (px + x) / 2;
      g.bezierCurveTo(mx, py, mx, y, x, y);
    }
  };
  // area (own layer, faded at both ends so it has no hard edges)
  {
    const layer = createCanvas(g.canvas.width, g.canvas.height);
    const lg = layer.getContext('2d');
    const save = g;
    g = lg;
    path();
    g = save;
    lg.lineTo(x1, yBase + 140);
    lg.lineTo(x0, yBase + 140);
    lg.closePath();
    const area = lg.createLinearGradient(0, yTop, 0, yBase + 140);
    area.addColorStop(0, 'rgba(52,211,153,0.24)');
    area.addColorStop(1, 'rgba(52,211,153,0)');
    lg.fillStyle = area;
    lg.fill();
    lg.globalCompositeOperation = 'destination-in';
    const fx = lg.createLinearGradient(x0, 0, x1, 0);
    fx.addColorStop(0, 'rgba(0,0,0,0)');
    fx.addColorStop(0.35, 'rgba(0,0,0,1)');
    fx.addColorStop(0.9, 'rgba(0,0,0,1)');
    fx.addColorStop(1, 'rgba(0,0,0,0)');
    lg.fillStyle = fx;
    lg.fillRect(0, 0, layer.width, layer.height);
    g.drawImage(layer, 0, 0);
  }
  // line
  g.save();
  path();
  const line = g.createLinearGradient(x0, 0, x1, 0);
  line.addColorStop(0, 'rgba(52,211,153,0)');
  line.addColorStop(0.35, 'rgba(52,211,153,0.8)');
  line.addColorStop(1, '#d1fae5');
  g.strokeStyle = line;
  g.lineWidth = 5;
  g.lineCap = 'round';
  g.shadowColor = 'rgba(52,211,153,0.6)';
  g.shadowBlur = 18;
  g.stroke();
  g.restore();
  // end dot
  const [ex, ey] = pts.at(-1);
  g.save();
  g.fillStyle = '#d1fae5';
  g.shadowColor = 'rgba(110,231,183,0.9)';
  g.shadowBlur = 24;
  g.beginPath();
  g.arc(ex, ey, 9, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function grid(g, w, h) {
  g.save();
  g.strokeStyle = 'rgba(167,243,208,0.05)';
  g.lineWidth = 1;
  for (let y = 60; y < h; y += 60) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(w, y);
    g.stroke();
  }
  for (let x = 60; x < w; x += 60) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, h);
    g.stroke();
  }
  g.restore();
}

function avatar() {
  const size = 1024;
  const canvas = createCanvas(size, size);
  const g = canvas.getContext('2d');
  profileBackground(g, size, size, size / 2, size / 2);
  peaksMark(g, size / 2, size / 2 + size * 0.01, size * 0.5);
  return canvas;
}

/**
 * Wide brand artwork: wordmark on the left, grid + faint mark + rising chart
 * on the right. `text` places the wordmark (baseline y of name and tagline).
 */
function showcase(W, H, { nameY, taglineY, nameSize = 124, taglineSize = 34 }) {
  const canvas = createCanvas(W, H);
  const g = canvas.getContext('2d');
  profileBackground(g, W, H, W * 0.78, H * 0.35);
  // grid on the right, fading in from the middle
  {
    const layer = createCanvas(W, H);
    const lg = layer.getContext('2d');
    grid(lg, W, H);
    lg.globalCompositeOperation = 'destination-in';
    const fade = lg.createLinearGradient(W * 0.38, 0, W * 0.7, 0);
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(1, 'rgba(0,0,0,1)');
    lg.fillStyle = fade;
    lg.fillRect(0, 0, W, H);
    g.drawImage(layer, 0, 0);
  }
  // faint oversized mark on the right
  g.save();
  g.globalAlpha = 0.09;
  peaksMark(g, W * 0.86, H * 0.52, H * 1.15, { glow: false });
  g.restore();
  chart(g, W * 0.44, W * 0.93, H * 0.8, H * 0.2);
  g.fillStyle = '#ecfdf5';
  g.font = `800 ${nameSize}px Inter`;
  g.textBaseline = 'alphabetic';
  g.fillText('Mintora', 92, nameY);
  g.fillStyle = 'rgba(167,243,208,0.85)';
  g.font = `500 ${taglineSize}px Inter`;
  g.fillText('The global Discord economy', 98, taglineY);
  return canvas;
}

/** Discord profile banner. The text sits above the bottom-left corner, which the
 * avatar covers in Discord's profile popout (≈ x < 410, y > 280 at this size). */
const banner = () => showcase(1360, 480, { nameY: 196, taglineY: 250 });

/** Link preview (Open Graph / Twitter card) for the website, 1200×630. */
const ogImage = () => showcase(1200, 630, { nameY: 330, taglineY: 390 });

/** The mark alone on a transparent background (website header and sidebar). */
function logo(size) {
  const canvas = createCanvas(size, size);
  peaksMark(canvas.getContext('2d'), size / 2, size / 2, size * 0.78, { glow: false });
  return canvas;
}

/** App icon: the mark on the dark brand tile (favicons; Apple rounds it itself). */
function appIcon(size, { radius = 0 } = {}) {
  const canvas = createCanvas(size, size);
  const g = canvas.getContext('2d');
  if (radius) {
    g.beginPath();
    g.roundRect(0, 0, size, size, radius);
    g.clip();
  }
  profileBackground(g, size, size, size / 2, size / 2);
  peaksMark(g, size / 2, size / 2 + size * 0.01, size * 0.52, { glow: size >= 128 });
  return canvas;
}

export async function renderBrand() {
  ensureFonts();
  write(join(BRAND, 'coin-512.png'), coinImage(512));
  write(join(BRAND, 'coin-1024.png'), coinImage(1024));
  write(join(BRAND, 'avatar.png'), avatar());
  write(join(BRAND, 'banner.png'), banner());
  write(join(WEB, 'app', 'icon.png'), appIcon(256, { radius: 56 }));
  write(join(WEB, 'app', 'apple-icon.png'), appIcon(180));
  write(join(WEB, 'app', 'opengraph-image.png'), ogImage());
  write(join(WEB, 'app', 'twitter-image.png'), ogImage());
  write(join(WEB, 'public', 'brand', 'logo.png'), logo(256));
  console.log(`✔ brand assets → ${BRAND}`);
}
