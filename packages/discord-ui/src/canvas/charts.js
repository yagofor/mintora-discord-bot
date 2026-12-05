import { FONT, makeCanvas, roundRect, THEME, toPng } from './base.js';

const toNumber = (value) => (typeof value === 'bigint' ? Number(value) : Number(value));

function extent(values) {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (!Number.isFinite(min)) return [0, 1];
  if (min === max) {
    const pad = Math.abs(min) * 0.05 || 1;
    return [min - pad, max + pad];
  }
  // A minimum relative span: without it a 0.0001 % dip in a 10 bn treasury was
  // stretched over the whole panel and drawn as a cliff.
  const mid = (min + max) / 2;
  const span = Math.max(max - min, Math.abs(mid) * MIN_RELATIVE_SPAN, 1e-9);
  const pad = span * 0.58;
  return [mid - pad, mid + pad];
}

/** Smallest visible range as a share of the value (0.5 %). */
const MIN_RELATIVE_SPAN = 0.005;
/** Changes below this read as flat ("■ 0.00%") instead of a red ▼. */
const FLAT_CHANGE = 0.00005;

function shortNumber(value) {
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${(value / 1e12).toFixed(1)}T`;
  if (abs >= 1e9) return `${(value / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  if (abs >= 1e4) return `${(value / 1e3).toFixed(1)}K`;
  if (abs >= 100) return value.toFixed(0);
  if (abs >= 1) return value.toFixed(2);
  return value.toFixed(3);
}

function hexToRgba(hex, alpha) {
  const value = hex.replace('#', '');
  const r = Number.parseInt(value.slice(0, 2), 16);
  const g = Number.parseInt(value.slice(2, 4), 16);
  const b = Number.parseInt(value.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** Draws a smoothed line + gradient area into a rectangle. */
function drawSeries(ctx, points, box, [min, max], color, { fill = true, width = 3 } = {}) {
  if (points.length < 2) return;
  const xs = points.map((point) => point.x);
  const x0 = xs[0];
  const x1 = xs[xs.length - 1] === x0 ? x0 + 1 : xs[xs.length - 1];
  const sx = (x) => box.x + ((x - x0) / (x1 - x0)) * box.w;
  const sy = (y) => box.y + box.h - ((y - min) / (max - min)) * box.h;
  const coords = points.map((point) => [sx(point.x), sy(point.y)]);

  const path = () => {
    ctx.moveTo(coords[0][0], coords[0][1]);
    for (let i = 1; i < coords.length; i++) {
      const [px, py] = coords[i - 1];
      const [cx, cy] = coords[i];
      const mx = (px + cx) / 2;
      ctx.bezierCurveTo(mx, py, mx, cy, cx, cy);
    }
  };

  if (fill) {
    const gradient = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
    gradient.addColorStop(0, hexToRgba(color, 0.35));
    gradient.addColorStop(1, hexToRgba(color, 0));
    ctx.beginPath();
    path();
    ctx.lineTo(coords[coords.length - 1][0], box.y + box.h);
    ctx.lineTo(coords[0][0], box.y + box.h);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();
  }
  ctx.beginPath();
  path();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  const [lx, ly] = coords[coords.length - 1];
  ctx.beginPath();
  ctx.arc(lx, ly, 9, 0, Math.PI * 2);
  ctx.fillStyle = hexToRgba(color, 0.25);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(lx, ly, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function formatDate(time, span) {
  const date = new Date(time);
  if (span <= 2 * 86_400_000)
    return `${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')}`;
  return `${String(date.getUTCDate()).padStart(2, '0')}.${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Line chart PNG.
 * @param {{ title?: string, subtitle?: string, value?: string, change?: number, points: { x: number|Date, y: number|bigint }[],
 *           color?: string, width?: number, height?: number, format?: (n: number) => string, markers?: { x: number|Date, label: string }[] }} options
 */
export async function lineChart({
  title,
  subtitle,
  value,
  change,
  points,
  color,
  width = 960,
  height = 440,
  format = shortNumber,
  markers = [],
}) {
  const { canvas, ctx } = makeCanvas(width, height);
  ctx.fillStyle = THEME.background;
  roundRect(ctx, 0, 0, width, height, 28);
  ctx.fill();

  const series = points.map((point) => ({ x: new Date(point.x).getTime(), y: toNumber(point.y) }));
  const lineColor = color ?? (change === undefined || change >= 0 ? THEME.up : THEME.down);

  ctx.fillStyle = THEME.text;
  ctx.font = `700 30px ${FONT}`;
  if (title) ctx.fillText(title, 36, 56);
  ctx.fillStyle = THEME.muted;
  ctx.font = `500 18px ${FONT}`;
  if (subtitle) ctx.fillText(subtitle, 36, 84);
  if (value) {
    ctx.textAlign = 'right';
    ctx.fillStyle = THEME.text;
    ctx.font = `800 32px ${FONT}`;
    ctx.fillText(value, width - 36, 56);
    if (change !== undefined) {
      ctx.fillStyle = change >= 0 ? THEME.up : THEME.down;
      ctx.font = `600 19px ${FONT}`;
      ctx.fillText(`${change >= 0 ? '▲' : '▼'} ${(Math.abs(change) * 100).toFixed(2)}%`, width - 36, 84);
    }
    ctx.textAlign = 'left';
  }

  const box = { x: 36, y: 112, w: width - 36 - 96, h: height - 112 - 52 };
  const range = extent(series.map((point) => point.y));

  ctx.font = `500 15px ${FONT}`;
  for (let i = 0; i <= 4; i++) {
    const y = box.y + (box.h * i) / 4;
    ctx.strokeStyle = THEME.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(box.x, y);
    ctx.lineTo(box.x + box.w, y);
    ctx.stroke();
    const label = format(range[1] - ((range[1] - range[0]) * i) / 4);
    ctx.fillStyle = THEME.axis;
    ctx.fillText(label, box.x + box.w + 12, y + 5);
  }

  if (series.length >= 2) {
    const span = series[series.length - 1].x - series[0].x;
    ctx.fillStyle = THEME.axis;
    for (let i = 0; i <= 4; i++) {
      const x = box.x + (box.w * i) / 4;
      const time = series[0].x + (span * i) / 4;
      ctx.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
      ctx.fillText(formatDate(time, span), x, box.y + box.h + 30);
    }
    ctx.textAlign = 'left';
    for (const marker of markers) {
      const time = new Date(marker.x).getTime();
      if (time < series[0].x || time > series[series.length - 1].x) continue;
      const x = box.x + ((time - series[0].x) / Math.max(1, span)) * box.w;
      ctx.strokeStyle = 'rgba(255,193,7,0.55)';
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(x, box.y);
      ctx.lineTo(x, box.y + box.h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffc107';
      ctx.font = `600 14px ${FONT}`;
      ctx.fillText(marker.label, Math.min(x + 6, box.x + box.w - 60), box.y + 16);
    }
    drawSeries(ctx, series, box, range, lineColor);
  } else {
    ctx.fillStyle = THEME.muted;
    ctx.font = `600 22px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('…', box.x + box.w / 2, box.y + box.h / 2);
    ctx.textAlign = 'left';
  }
  return toPng(canvas);
}

/**
 * Grid of small panels with a big number and a sparkline — the central bank dashboard.
 * @param {{ panels: { title: string, value: string, change?: number, points: { x: any, y: any }[], color?: string }[], columns?: number }} options
 */
export async function panelGrid({ panels, columns = 2, panelWidth = 470, panelHeight = 210, gap = 20 }) {
  const rows = Math.ceil(panels.length / columns);
  const width = columns * panelWidth + (columns + 1) * gap;
  const height = rows * panelHeight + (rows + 1) * gap;
  const { canvas, ctx } = makeCanvas(width, height);
  ctx.fillStyle = THEME.background;
  roundRect(ctx, 0, 0, width, height, 28);
  ctx.fill();

  panels.forEach((panel, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = gap + col * (panelWidth + gap);
    const y = gap + row * (panelHeight + gap);
    ctx.fillStyle = THEME.panel;
    roundRect(ctx, x, y, panelWidth, panelHeight, 20);
    ctx.fill();

    ctx.fillStyle = THEME.muted;
    ctx.font = `600 17px ${FONT}`;
    ctx.fillText(panel.title, x + 22, y + 36);
    ctx.fillStyle = THEME.text;
    ctx.font = `800 30px ${FONT}`;
    ctx.fillText(panel.value, x + 22, y + 76);
    if (panel.change !== undefined && Number.isFinite(panel.change)) {
      ctx.textAlign = 'right';
      const flat = Math.abs(panel.change) < FLAT_CHANGE;
      ctx.fillStyle = flat ? THEME.muted : panel.change > 0 ? THEME.up : THEME.down;
      ctx.font = `700 18px ${FONT}`;
      ctx.fillText(
        `${flat ? '■' : panel.change > 0 ? '▲' : '▼'} ${(Math.abs(panel.change) * 100).toFixed(2)}%`,
        x + panelWidth - 22,
        y + 36,
      );
      ctx.textAlign = 'left';
    }
    const series = (panel.points ?? []).map((point) => ({
      x: new Date(point.x).getTime(),
      y: toNumber(point.y),
    }));
    const box = { x: x + 22, y: y + 96, w: panelWidth - 44, h: panelHeight - 116 };
    if (series.length >= 2) {
      drawSeries(ctx, series, box, extent(series.map((point) => point.y)), panel.color ?? THEME.accent, {
        width: 2.5,
      });
    } else {
      ctx.strokeStyle = THEME.grid;
      ctx.beginPath();
      ctx.moveTo(box.x, box.y + box.h / 2);
      ctx.lineTo(box.x + box.w, box.y + box.h / 2);
      ctx.stroke();
    }
  });
  return toPng(canvas);
}

export { shortNumber };
