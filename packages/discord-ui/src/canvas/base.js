import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';

const require = createRequire(import.meta.url);
let fontsReady = false;

/** Registers the bundled Inter font family (works on any host, no system fonts needed). */
export function ensureFonts() {
  if (fontsReady) return;
  fontsReady = true;
  try {
    const base = dirname(require.resolve('@expo-google-fonts/inter/package.json'));
    for (const weight of ['400Regular', '500Medium', '600SemiBold', '700Bold', '800ExtraBold']) {
      GlobalFonts.registerFromPath(join(base, weight, `Inter_${weight}.ttf`), 'Inter');
    }
  } catch {
    // fall back to whatever sans-serif font the system provides
  }
}

export const FONT = 'Inter, "DejaVu Sans", sans-serif';

export const THEME = Object.freeze({
  background: '#16171a',
  panel: '#1f2125',
  grid: 'rgba(255,255,255,0.06)',
  axis: 'rgba(255,255,255,0.45)',
  text: '#f2f3f5',
  muted: '#9aa0a8',
  up: '#3ecf8e',
  down: '#ff6b6b',
  accent: '#3eb489',
});

export function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

export function makeCanvas(width, height) {
  ensureFonts();
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  return { canvas, ctx };
}

export const toPng = (canvas) => canvas.encode('png');
