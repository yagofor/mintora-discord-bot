import { loadImage } from '@napi-rs/canvas';
import { FONT, makeCanvas, roundRect, THEME, toPng } from './base.js';

/** Background gradients for profile cards (purchasable cosmetics). */
export const BACKGROUNDS = Object.freeze({
  default: ['#1f2a2e', '#16171a'],
  midnight: ['#0f2027', '#203a43'],
  ocean: ['#0b486b', '#3b8686'],
  forest: ['#134e5e', '#71b280'],
  sunset: ['#ee0979', '#ff6a00'],
  sakura: ['#ff758c', '#ff7eb3'],
  neon: ['#7f00ff', '#e100ff'],
  gold: ['#b8860b', '#3d2e00'],
  galaxy: ['#141e30', '#6a3093'],
});

async function avatarImage(url) {
  if (!url) return null;
  try {
    return await loadImage(url);
  } catch {
    return null;
  }
}

function drawAvatar(ctx, image, x, y, size, ring = THEME.accent) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2 + 5, 0, Math.PI * 2);
  ctx.fillStyle = ring;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (image) ctx.drawImage(image, x, y, size, size);
  else {
    ctx.fillStyle = '#2b2d31';
    ctx.fillRect(x, y, size, size);
  }
  ctx.restore();
}

function fitText(ctx, text, maxWidth, weight, size) {
  let current = size;
  ctx.font = `${weight} ${current}px ${FONT}`;
  while (ctx.measureText(text).width > maxWidth && current > 14) {
    current -= 2;
    ctx.font = `${weight} ${current}px ${FONT}`;
  }
  return current;
}

/**
 * Profile card: avatar, name, title, level progress and key stats.
 * @param {{ name: string, title?: string, avatarUrl?: string, level: number, prestige?: number, xp: number, xpNeeded: number,
 *           stats: { label: string, value: string }[], badges?: string[], background?: string, accent?: string, footer?: string }} data
 */
export async function profileCard(data) {
  const width = 1000;
  const height = 420;
  const { canvas, ctx } = makeCanvas(width, height);
  const [from, to] = BACKGROUNDS[data.background] ?? BACKGROUNDS.default;
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, from);
  gradient.addColorStop(1, to);
  ctx.fillStyle = gradient;
  roundRect(ctx, 0, 0, width, height, 32);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  roundRect(ctx, 20, 20, width - 40, height - 40, 26);
  ctx.fill();

  const accent = data.accent ?? THEME.accent;
  drawAvatar(ctx, await avatarImage(data.avatarUrl), 52, 52, 150, accent);

  ctx.fillStyle = THEME.text;
  fitText(ctx, data.name, 520, 800, 44);
  ctx.fillText(data.name, 236, 104);
  if (data.title) {
    ctx.fillStyle = accent;
    ctx.font = `600 22px ${FONT}`;
    ctx.fillText(data.title, 238, 138);
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = THEME.text;
  ctx.font = `800 54px ${FONT}`;
  ctx.fillText(String(data.level), width - 56, 104);
  ctx.fillStyle = THEME.muted;
  ctx.font = `600 18px ${FONT}`;
  ctx.fillText(data.prestige ? `LEVEL · PRESTIGE ${data.prestige}` : 'LEVEL', width - 56, 134);
  ctx.textAlign = 'left';

  const barX = 238;
  const barY = 168;
  const barW = width - barX - 56;
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  roundRect(ctx, barX, barY, barW, 18, 9);
  ctx.fill();
  const ratio = Math.max(0, Math.min(1, data.xp / Math.max(1, data.xpNeeded)));
  if (ratio > 0) {
    ctx.fillStyle = accent;
    roundRect(ctx, barX, barY, Math.max(18, barW * ratio), 18, 9);
    ctx.fill();
  }
  ctx.fillStyle = THEME.muted;
  ctx.font = `500 16px ${FONT}`;
  ctx.fillText(
    `${data.xp.toLocaleString('en-US')} / ${data.xpNeeded.toLocaleString('en-US')} XP`,
    barX,
    barY + 42,
  );

  const stats = data.stats.slice(0, 4);
  const cellW = (width - 104) / Math.max(1, stats.length);
  stats.forEach((stat, index) => {
    const x = 52 + index * cellW;
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    roundRect(ctx, x, 252, cellW - 16, 96, 18);
    ctx.fill();
    ctx.fillStyle = THEME.muted;
    ctx.font = `600 16px ${FONT}`;
    ctx.fillText(stat.label.toUpperCase(), x + 18, 284);
    ctx.fillStyle = THEME.text;
    fitText(ctx, stat.value, cellW - 52, 800, 28);
    ctx.fillText(stat.value, x + 18, 324);
  });

  if (data.footer) {
    ctx.fillStyle = THEME.muted;
    ctx.font = `500 16px ${FONT}`;
    ctx.fillText(data.footer, 52, 384);
  }
  return toPng(canvas);
}

/** Level-up banner. */
export async function levelUpCard({ name, avatarUrl, level, rewards = [], accent = THEME.accent }) {
  const width = 900;
  const height = 260;
  const { canvas, ctx } = makeCanvas(width, height);
  const gradient = ctx.createLinearGradient(0, 0, width, 0);
  gradient.addColorStop(0, '#1b1c20');
  gradient.addColorStop(1, '#2a2440');
  ctx.fillStyle = gradient;
  roundRect(ctx, 0, 0, width, height, 30);
  ctx.fill();
  drawAvatar(ctx, await avatarImage(avatarUrl), 40, 55, 150, accent);
  ctx.fillStyle = accent;
  ctx.font = `700 24px ${FONT}`;
  ctx.fillText('LEVEL UP', 230, 92);
  ctx.fillStyle = THEME.text;
  fitText(ctx, name, 420, 800, 40);
  ctx.fillText(name, 230, 140);
  ctx.fillStyle = THEME.muted;
  ctx.font = `500 20px ${FONT}`;
  ctx.fillText(rewards.join('  ·  ').slice(0, 70), 230, 182);
  ctx.textAlign = 'right';
  ctx.fillStyle = THEME.text;
  ctx.font = `800 110px ${FONT}`;
  ctx.fillText(String(level), width - 44, 170);
  return toPng(canvas);
}

/** Welcome image for the support server. */
export async function welcomeCard({ name, avatarUrl, memberCount, subtitle, accent = THEME.accent }) {
  const width = 1000;
  const height = 300;
  const { canvas, ctx } = makeCanvas(width, height);
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#0f2027');
  gradient.addColorStop(1, '#2c5364');
  ctx.fillStyle = gradient;
  roundRect(ctx, 0, 0, width, height, 30);
  ctx.fill();
  drawAvatar(ctx, await avatarImage(avatarUrl), 60, 65, 170, accent);
  ctx.fillStyle = THEME.muted;
  ctx.font = `600 24px ${FONT}`;
  ctx.fillText('WELCOME', 280, 110);
  ctx.fillStyle = THEME.text;
  fitText(ctx, name, 640, 800, 52);
  ctx.fillText(name, 280, 170);
  ctx.fillStyle = accent;
  ctx.font = `600 24px ${FONT}`;
  ctx.fillText(subtitle ?? `Member #${memberCount}`, 280, 214);
  return toPng(canvas);
}
