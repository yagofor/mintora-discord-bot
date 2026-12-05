/**
 * Hand-drawn Mintora artwork shared by the emoji set and the brand assets:
 * the Mint coin, the "Mint UI" badges (system symbols), status orbs, grid
 * tiles, playing-card suits, progress bar pieces and the language flags.
 *
 * Every function draws on a 2D context in a 128 × 128 design space unless it
 * takes an explicit centre/radius, so the same art scales to any size.
 */

/* ───────────── palette ───────────── */

/** Brand gradients [light, dark]. Mint is the house colour (#3EB489). */
export const PALETTE = {
  mint: ['#6ff0c0', '#1d9a6c'],
  emerald: ['#3fcf98', '#0f6e4c'],
  crimson: ['#ff7286', '#cf2744'],
  coral: ['#ff9a7a', '#e5503d'],
  amber: ['#ffd36a', '#f08a1c'],
  gold: ['#ffe28a', '#e2a023'],
  sky: ['#78c0ff', '#2f6fe2'],
  indigo: ['#9aa4ff', '#4b52d9'],
  violet: ['#c39bff', '#7444dc'],
  slate: ['#8592ab', '#4a546b'],
  graphite: ['#5b6273', '#23272f'],
  snow: ['#ffffff', '#cfd6e0'],
  brown: ['#c99366', '#7d4f2c'],
};

/* ───────────── primitives ───────────── */

export function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export function vertical(g, y0, y1, ...stops) {
  const gradient = g.createLinearGradient(0, y0, 0, y1);
  for (const [index, color] of stops.entries()) gradient.addColorStop(index / (stops.length - 1), color);
  return gradient;
}

function radial(g, x, y, r0, x1, y1, r1, stops) {
  const gradient = g.createRadialGradient(x, y, r0, x1, y1, r1);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

/** Soft contact shadow under every piece of art so it sits on both Discord themes. */
function withShadow(g, draw, { blur = 5, y = 2.5, alpha = 0.32 } = {}) {
  g.save();
  g.shadowColor = `rgba(6, 18, 14, ${alpha})`;
  g.shadowBlur = blur;
  g.shadowOffsetY = y;
  draw();
  g.restore();
}

/** Glossy "candy" fill for a closed path already on the context. */
function glossFill(g, path, [light, dark], { top = 12, bottom = 116 } = {}) {
  withShadow(g, () => {
    path();
    g.fillStyle = vertical(g, top, bottom, light, dark);
    g.fill();
  });
  g.save();
  path();
  g.clip();
  // inner bottom shade
  g.fillStyle = vertical(g, bottom - 34, bottom, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.16)');
  g.fillRect(0, bottom - 34, 128, 34);
  // top gloss
  g.fillStyle = vertical(g, top, top + 46, 'rgba(255,255,255,0.42)', 'rgba(255,255,255,0)');
  g.fillRect(0, top, 128, 46);
  g.restore();
  g.save();
  path();
  g.strokeStyle = 'rgba(255,255,255,0.28)';
  g.lineWidth = 2;
  g.stroke();
  g.restore();
}

/* ───────────── the Mint coin ───────────── */

/** The Mintora monogram: a geometric M with a pointed valley. Unit = coin radius. */
const M_POINTS = [
  [-0.47, 0.37],
  [-0.47, -0.37],
  [-0.27, -0.37],
  [0, 0.02],
  [0.27, -0.37],
  [0.47, -0.37],
  [0.47, 0.37],
  [0.29, 0.37],
  [0.29, -0.06],
  [0.07, 0.25],
  [-0.07, 0.25],
  [-0.29, -0.06],
  [-0.29, 0.37],
];

function monogramPath(g, cx, cy, r, dy = 0) {
  g.beginPath();
  M_POINTS.forEach(([x, y], index) => {
    const px = cx + x * r;
    const py = cy + y * r + dy;
    if (index === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  });
  g.closePath();
}

/**
 * Draws the Mint coin centred on (cx, cy) with radius r.
 * `detail` adds the reeded edge, guilloché ring and sparkle (logo / avatar sizes).
 */
export function drawCoin(g, cx, cy, r, { detail = false, shadow = true } = {}) {
  const ring = (radius) => {
    g.beginPath();
    g.arc(cx, cy, radius, 0, Math.PI * 2);
  };

  // coin thickness: the milled side peeking out below the face
  const depth = r * 0.075;
  g.save();
  if (shadow) {
    g.shadowColor = 'rgba(4, 30, 20, 0.5)';
    g.shadowBlur = r * 0.14;
    g.shadowOffsetY = r * 0.06;
  }
  g.beginPath();
  g.arc(cx, cy + depth, r, 0, Math.PI * 2);
  g.fillStyle = vertical(g, cy, cy + r + depth, '#147a52', '#0a4a32', '#062e1f');
  g.fill();
  g.restore();
  if (detail) {
    g.save();
    g.beginPath();
    g.arc(cx, cy + depth, r, 0, Math.PI);
    g.arc(cx, cy, r, Math.PI, 0, true);
    g.closePath();
    g.clip();
    const ticks = 90;
    g.lineWidth = Math.max(1, r * 0.012);
    for (let i = 0; i <= ticks; i++) {
      const x = cx - r + (2 * r * i) / ticks;
      g.strokeStyle = 'rgba(140,255,205,0.16)';
      g.beginPath();
      g.moveTo(x, cy);
      g.lineTo(x, cy + r + depth);
      g.stroke();
    }
    g.restore();
  }

  // body
  g.save();
  ring(r);
  const edge = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  edge.addColorStop(0, '#b6ffe4');
  edge.addColorStop(0.35, '#4fd7a3');
  edge.addColorStop(0.7, '#17845b');
  edge.addColorStop(1, '#0b5a3d');
  g.fillStyle = edge;
  g.fill();
  g.restore();

  // reeded (milled) edge
  if (detail) {
    g.save();
    ring(r);
    g.clip();
    const ticks = 120;
    g.lineWidth = Math.max(1, (r * Math.PI * 2) / ticks / 2.4);
    for (let i = 0; i < ticks; i++) {
      const a = (i / ticks) * Math.PI * 2;
      g.strokeStyle = i % 2 ? 'rgba(255,255,255,0.18)' : 'rgba(0,40,26,0.22)';
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9);
      g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      g.stroke();
    }
    g.restore();
  }

  // rim bevel: bright top-left lip, dark bottom-right lip
  const lip = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  lip.addColorStop(0, 'rgba(255,255,255,0.85)');
  lip.addColorStop(0.5, 'rgba(255,255,255,0.1)');
  lip.addColorStop(1, 'rgba(0,50,32,0.6)');
  ring(r * 0.86);
  g.strokeStyle = lip;
  g.lineWidth = r * 0.05;
  g.stroke();

  // recessed face
  ring(r * 0.83);
  g.fillStyle = radial(g, cx - r * 0.3, cy - r * 0.35, r * 0.05, cx, cy, r * 0.95, [
    [0, '#7ef0c4'],
    [0.45, '#34b985'],
    [1, '#137450'],
  ]);
  g.fill();
  // face inner shadow (recess)
  const recess = g.createLinearGradient(cx, cy - r * 0.83, cx, cy + r * 0.83);
  recess.addColorStop(0, 'rgba(0,45,30,0.35)');
  recess.addColorStop(0.18, 'rgba(0,45,30,0)');
  recess.addColorStop(0.85, 'rgba(255,255,255,0)');
  recess.addColorStop(1, 'rgba(255,255,255,0.22)');
  ring(r * 0.83);
  g.fillStyle = recess;
  g.fill();

  if (detail) {
    // guilloché rosette engraved in the face
    g.save();
    ring(r * 0.8);
    g.clip();
    g.strokeStyle = 'rgba(220,255,240,0.12)';
    g.lineWidth = Math.max(0.6, r * 0.005);
    const petals = 12;
    const lines = 8;
    for (let k = 0; k < lines; k++) {
      g.beginPath();
      for (let i = 0; i <= 720; i++) {
        const t = (i / 720) * Math.PI * 2;
        const rr = r * (0.62 + 0.05 * Math.sin(petals * t + (k / lines) * Math.PI * 2));
        const x = cx + Math.cos(t) * rr;
        const y = cy + Math.sin(t) * rr;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    g.restore();
    // beaded inner ring
    const beads = 48;
    g.fillStyle = 'rgba(225,255,242,0.45)';
    for (let i = 0; i < beads; i++) {
      const a = (i / beads) * Math.PI * 2;
      g.beginPath();
      g.arc(cx + Math.cos(a) * r * 0.75, cy + Math.sin(a) * r * 0.75, r * 0.013, 0, Math.PI * 2);
      g.fill();
    }
  } else {
    ring(r * 0.73);
    g.strokeStyle = 'rgba(225,255,242,0.32)';
    g.lineWidth = Math.max(1.2, r * 0.035);
    g.stroke();
  }

  // embossed monogram: drop, highlight, body
  const mr = r * 1.02;
  g.save();
  monogramPath(g, cx, cy, mr, r * 0.055);
  g.fillStyle = 'rgba(0,52,34,0.55)';
  g.fill();
  g.restore();
  g.save();
  monogramPath(g, cx, cy, mr, -r * 0.018);
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.fill();
  g.restore();
  g.save();
  monogramPath(g, cx, cy, mr);
  g.fillStyle = vertical(g, cy - r * 0.4, cy + r * 0.4, '#ffffff', '#d5fbea', '#a9f0d2');
  g.lineJoin = 'round';
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.6)';
  g.lineWidth = Math.max(0.8, r * 0.012);
  g.stroke();
  g.restore();

  // specular sweep across the upper-left of the coin
  g.save();
  ring(r);
  g.clip();
  g.translate(cx, cy);
  g.rotate(-0.65);
  g.beginPath();
  g.ellipse(0, -r * 0.62, r * 0.78, r * 0.3, 0, 0, Math.PI * 2);
  g.fillStyle = vertical(g, -r * 0.92, -r * 0.32, 'rgba(255,255,255,0.42)', 'rgba(255,255,255,0)');
  g.fill();
  g.restore();

  if (detail) sparkle(g, cx + r * 0.6, cy - r * 0.62, r * 0.17);
}

/** Four-point sparkle. */
export function sparkle(g, x, y, size, color = '#ffffff') {
  g.save();
  g.shadowColor = 'rgba(160,255,220,0.9)';
  g.shadowBlur = size * 0.8;
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x, y - size);
  g.quadraticCurveTo(x + size * 0.12, y - size * 0.12, x + size, y);
  g.quadraticCurveTo(x + size * 0.12, y + size * 0.12, x, y + size);
  g.quadraticCurveTo(x - size * 0.12, y + size * 0.12, x - size, y);
  g.quadraticCurveTo(x - size * 0.12, y - size * 0.12, x, y - size);
  g.fill();
  g.restore();
}

/* ───────────── Mint UI badges ───────────── */

const SQUIRCLE = () => (g) => roundRect(g, 10, 10, 108, 108, 32);
const CIRCLE = () => (g) => {
  g.beginPath();
  g.arc(64, 64, 54, 0, Math.PI * 2);
};

/** White symbol strokes with a soft inset shadow. */
function symbol(g, draw, { width = 15, fill = false, color = '#ffffff' } = {}) {
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = width;
  g.strokeStyle = color;
  g.fillStyle = color;
  g.shadowColor = 'rgba(0,0,0,0.22)';
  g.shadowBlur = 3;
  g.shadowOffsetY = 2;
  g.beginPath();
  draw(g);
  if (fill) g.fill();
  else g.stroke();
  g.restore();
}

const arrowHead = (g, x, y, angle, size = 20) => {
  g.moveTo(x + Math.cos(angle + 2.4) * size, y + Math.sin(angle + 2.4) * size);
  g.lineTo(x, y);
  g.lineTo(x + Math.cos(angle - 2.4) * size, y + Math.sin(angle - 2.4) * size);
};

const tri = (g, points) => {
  g.moveTo(...points[0]);
  for (const point of points.slice(1)) g.lineTo(...point);
  g.closePath();
};

/** Symbol drawers keyed by the Fluent glyph name they replace. */
export const BADGES = {
  'check-mark-button': { shape: 'squircle', tone: 'mint', draw: (g) => checkmark(g) },
  'check-box-with-check': { shape: 'squircle', tone: 'slate', draw: (g) => checkmark(g) },
  'cross-mark': { shape: 'squircle', tone: 'crimson', draw: (g) => cross(g) },
  multiply: { shape: 'circle', tone: 'slate', draw: (g) => cross(g, 20) },
  plus: { shape: 'circle', tone: 'mint', draw: (g) => plus(g) },
  minus: {
    shape: 'circle',
    tone: 'coral',
    draw: (g) =>
      symbol(g, (c) => {
        c.moveTo(38, 64);
        c.lineTo(90, 64);
      }),
  },
  information: {
    shape: 'squircle',
    tone: 'sky',
    draw: (g) => {
      symbol(g, (c) => c.arc(64, 38, 9, 0, Math.PI * 2), { fill: true });
      symbol(
        g,
        (c) => {
          c.moveTo(64, 58);
          c.lineTo(64, 92);
        },
        { width: 16 },
      );
    },
  },
  'red-question-mark': { shape: 'circle', tone: 'crimson', draw: (g) => question(g) },
  'white-question-mark': { shape: 'circle', tone: 'slate', draw: (g) => question(g) },
  warning: { shape: 'triangle', tone: 'amber', draw: (g) => exclaim(g, '#3a2604') },
  'up-arrow': { shape: 'squircle', tone: 'slate', draw: (g) => arrow(g, -Math.PI / 2) },
  'down-arrow': { shape: 'squircle', tone: 'slate', draw: (g) => arrow(g, Math.PI / 2) },
  'right-arrow': { shape: 'squircle', tone: 'slate', draw: (g) => arrow(g, 0) },
  'left-arrow': { shape: 'squircle', tone: 'slate', draw: (g) => arrow(g, Math.PI) },
  'upwards-button': {
    shape: 'squircle',
    tone: 'slate',
    draw: (g) =>
      symbol(
        g,
        (c) =>
          tri(c, [
            [64, 38],
            [92, 84],
            [36, 84],
          ]),
        { fill: true },
      ),
  },
  'play-button': {
    shape: 'squircle',
    tone: 'slate',
    draw: (g) =>
      symbol(
        g,
        (c) =>
          tri(c, [
            [48, 38],
            [92, 64],
            [48, 90],
          ]),
        { fill: true },
      ),
  },
  'reverse-button': {
    shape: 'squircle',
    tone: 'slate',
    draw: (g) =>
      symbol(
        g,
        (c) =>
          tri(c, [
            [80, 38],
            [36, 64],
            [80, 90],
          ]),
        { fill: true },
      ),
  },
  'pause-button': {
    shape: 'squircle',
    tone: 'slate',
    draw: (g) =>
      symbol(
        g,
        (c) => {
          c.moveTo(50, 42);
          c.lineTo(50, 86);
          c.moveTo(78, 42);
          c.lineTo(78, 86);
        },
        { width: 16 },
      ),
  },
  'next-track-button': {
    shape: 'squircle',
    tone: 'slate',
    draw: (g) => {
      symbol(
        g,
        (c) => {
          tri(c, [
            [36, 42],
            [62, 64],
            [36, 86],
          ]);
          tri(c, [
            [60, 42],
            [86, 64],
            [60, 86],
          ]);
        },
        { fill: true },
      );
      symbol(
        g,
        (c) => {
          c.moveTo(92, 44);
          c.lineTo(92, 84);
        },
        { width: 8 },
      );
    },
  },
  'last-track-button': {
    shape: 'squircle',
    tone: 'slate',
    draw: (g) => {
      symbol(
        g,
        (c) => {
          tri(c, [
            [92, 42],
            [66, 64],
            [92, 86],
          ]);
          tri(c, [
            [68, 42],
            [42, 64],
            [68, 86],
          ]);
        },
        { fill: true },
      );
      symbol(
        g,
        (c) => {
          c.moveTo(36, 44);
          c.lineTo(36, 84);
        },
        { width: 8 },
      );
    },
  },
  'right-arrow-curving-left': {
    shape: 'squircle',
    tone: 'slate',
    draw: (g) =>
      symbol(
        g,
        (c) => {
          c.moveTo(42, 50);
          c.lineTo(74, 50);
          c.arc(74, 68, 18, -Math.PI / 2, Math.PI / 2);
          c.lineTo(56, 86);
          arrowHead(c, 40, 50, Math.PI, 17);
        },
        { width: 13 },
      ),
  },
  'repeat-button': { shape: 'squircle', tone: 'slate', draw: (g) => cycle(g, false) },
  'counterclockwise-arrows-button': { shape: 'squircle', tone: 'slate', draw: (g) => cycle(g, true) },
  infinity: {
    shape: 'squircle',
    tone: 'violet',
    draw: (g) =>
      symbol(
        g,
        (c) => {
          c.moveTo(64, 64);
          c.bezierCurveTo(78, 44, 98, 44, 98, 64);
          c.bezierCurveTo(98, 84, 78, 84, 64, 64);
          c.bezierCurveTo(50, 44, 30, 44, 30, 64);
          c.bezierCurveTo(30, 84, 50, 84, 64, 64);
        },
        { width: 12 },
      ),
  },
  'chart-increasing': { shape: 'squircle', tone: 'mint', draw: (g) => trend(g, true) },
  'chart-decreasing': { shape: 'squircle', tone: 'crimson', draw: (g) => trend(g, false) },
  'chart-increasing-with-yen': {
    shape: 'squircle',
    tone: 'emerald',
    draw: (g) => {
      symbol(
        g,
        (c) => {
          c.moveTo(40, 92);
          c.lineTo(40, 76);
          c.moveTo(64, 92);
          c.lineTo(64, 62);
          c.moveTo(88, 92);
          c.lineTo(88, 46);
        },
        { width: 14 },
      );
      symbol(
        g,
        (c) => {
          c.moveTo(34, 56);
          c.lineTo(56, 40);
          c.lineTo(70, 46);
          c.lineTo(92, 28);
          arrowHead(c, 94, 27, -0.7, 12);
        },
        { width: 7, color: '#eafff6' },
      );
    },
  },
  'keycap-7': {
    shape: 'squircle',
    tone: 'gold',
    draw: (g) =>
      symbol(
        g,
        (c) => {
          c.moveTo(42, 40);
          c.lineTo(86, 40);
          c.lineTo(58, 92);
        },
        { width: 15, color: '#5a3a00' },
      ),
  },
};

function trend(g, up) {
  g.save();
  if (!up) {
    g.translate(0, 128);
    g.scale(1, -1);
  }
  // faint grid
  g.strokeStyle = 'rgba(255,255,255,0.22)';
  g.lineWidth = 3;
  g.beginPath();
  for (const y of [44, 64, 84]) {
    g.moveTo(30, y);
    g.lineTo(98, y);
  }
  g.stroke();
  symbol(
    g,
    (c) => {
      c.moveTo(30, 88);
      c.lineTo(52, 64);
      c.lineTo(68, 74);
      c.lineTo(94, 42);
      arrowHead(c, 96, 40, -0.88, 18);
    },
    { width: 13 },
  );
  g.restore();
}

function checkmark(g) {
  symbol(
    g,
    (c) => {
      c.moveTo(38, 66);
      c.lineTo(56, 84);
      c.lineTo(91, 45);
    },
    { width: 16 },
  );
}

function cross(g, inset = 24) {
  const lo = 40 + (inset - 24);
  const hi = 88 - (inset - 24);
  symbol(
    g,
    (c) => {
      c.moveTo(lo, lo);
      c.lineTo(hi, hi);
      c.moveTo(hi, lo);
      c.lineTo(lo, hi);
    },
    { width: 16 },
  );
}

function plus(g) {
  symbol(
    g,
    (c) => {
      c.moveTo(64, 38);
      c.lineTo(64, 90);
      c.moveTo(38, 64);
      c.lineTo(90, 64);
    },
    { width: 16 },
  );
}

function question(g) {
  symbol(
    g,
    (c) => {
      c.moveTo(46, 50);
      c.bezierCurveTo(46, 30, 82, 30, 82, 50);
      c.bezierCurveTo(82, 64, 64, 64, 64, 76);
    },
    { width: 14 },
  );
  symbol(g, (c) => c.arc(64, 94, 8.5, 0, Math.PI * 2), { fill: true });
}

function exclaim(g, color) {
  symbol(
    g,
    (c) => {
      c.moveTo(64, 50);
      c.lineTo(64, 76);
    },
    { width: 13, color },
  );
  symbol(g, (c) => c.arc(64, 93, 7.5, 0, Math.PI * 2), { fill: true, color });
}

function arrow(g, angle) {
  g.save();
  g.translate(64, 64);
  g.rotate(angle);
  g.translate(-64, -64);
  symbol(
    g,
    (c) => {
      c.moveTo(36, 64);
      c.lineTo(90, 64);
      arrowHead(c, 92, 64, 0, 22);
    },
    { width: 14 },
  );
  g.restore();
}

function cycle(g, counter) {
  g.save();
  if (counter) {
    g.translate(128, 0);
    g.scale(-1, 1);
  }
  symbol(
    g,
    (c) => {
      c.arc(64, 64, 27, Math.PI * 1.08, Math.PI * 1.9);
      arrowHead(c, 64 + Math.cos(Math.PI * 1.9) * 27, 64 + Math.sin(Math.PI * 1.9) * 27, 0.35, 15);
      c.moveTo(64 + Math.cos(Math.PI * 0.08) * 27, 64 + Math.sin(Math.PI * 0.08) * 27);
      c.arc(64, 64, 27, Math.PI * 0.08, Math.PI * 0.9);
      arrowHead(c, 64 + Math.cos(Math.PI * 0.9) * 27, 64 + Math.sin(Math.PI * 0.9) * 27, Math.PI + 0.35, 15);
    },
    { width: 12 },
  );
  g.restore();
}

export function badge(g, spec) {
  const tone = PALETTE[spec.tone] ?? PALETTE.slate;
  if (spec.shape === 'triangle') {
    const path = () => {
      g.beginPath();
      g.moveTo(64, 14);
      g.arcTo(122, 112, 6, 112, 12);
      g.arcTo(6, 112, 64, 14, 12);
      g.arcTo(64, 14, 122, 112, 12);
      g.closePath();
    };
    glossFill(g, path, tone, { top: 14, bottom: 112 });
  } else {
    const shape = spec.shape === 'circle' ? CIRCLE() : SQUIRCLE();
    glossFill(g, () => shape(g), tone, { top: 10, bottom: 118 });
  }
  spec.draw(g);
}

/* ───────────── orbs, tiles, suits ───────────── */

export const ORBS = {
  'green-circle': 'mint',
  'red-circle': 'crimson',
  'orange-circle': 'amber',
  'yellow-circle': 'gold',
  'purple-circle': 'violet',
  'blue-circle': 'sky',
  'white-circle': 'snow',
  'black-circle': 'graphite',
};

export const TILES = {
  'green-square': 'mint',
  'red-square': 'crimson',
  'brown-square': 'brown',
  'black-large-square': 'graphite',
  'white-large-square': 'snow',
};

/** Glossy status orb. */
export function orb(g, tone) {
  const [light, dark] = PALETTE[tone];
  withShadow(g, () => {
    g.beginPath();
    g.arc(64, 64, 44, 0, Math.PI * 2);
    g.fillStyle = radial(g, 50, 44, 4, 64, 64, 48, [
      [0, light],
      [1, dark],
    ]);
    g.fill();
  });
  g.beginPath();
  g.arc(64, 64, 43, 0, Math.PI * 2);
  g.strokeStyle = tone === 'snow' ? 'rgba(80,92,112,0.35)' : 'rgba(255,255,255,0.3)';
  g.lineWidth = 2;
  g.stroke();
  g.beginPath();
  g.ellipse(52, 42, 20, 11, -0.45, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255,255,255,0.45)';
  g.fill();
}

/** Grid tile (mines board, maps): fills the frame so tiles line up. */
export function gridTile(g, tone) {
  const path = () => roundRect(g, 8, 8, 112, 112, 22);
  glossFill(g, path, PALETTE[tone], { top: 8, bottom: 120 });
  if (tone === 'snow') {
    path();
    g.strokeStyle = 'rgba(80,92,112,0.35)';
    g.lineWidth = 2;
    g.stroke();
  }
}

export const SUITS = {
  'spade-suit': ['#20242d', 'spade'],
  'club-suit': ['#20242d', 'club'],
  'heart-suit': ['#e0304c', 'heart'],
  'diamond-suit': ['#e0304c', 'diamond'],
};

/** Playing-card chip: white card with the suit, readable on dark and light themes. */
export function suitCard(g, [color, kind]) {
  const path = () => roundRect(g, 20, 8, 88, 112, 16);
  withShadow(g, () => {
    path();
    g.fillStyle = vertical(g, 8, 120, '#ffffff', '#e6ebf2');
    g.fill();
  });
  path();
  g.strokeStyle = 'rgba(40,48,64,0.22)';
  g.lineWidth = 2;
  g.stroke();
  g.save();
  g.fillStyle = vertical(g, 32, 100, color === '#20242d' ? '#3a4150' : '#ff5a72', color);
  g.beginPath();
  suitPath(g, kind, 64, 66, 30);
  g.fill();
  g.restore();
}

function suitPath(g, kind, x, y, s) {
  if (kind === 'heart') {
    g.moveTo(x, y + s);
    g.bezierCurveTo(x - s * 1.5, y, x - s * 0.9, y - s * 1.15, x, y - s * 0.45);
    g.bezierCurveTo(x + s * 0.9, y - s * 1.15, x + s * 1.5, y, x, y + s);
  } else if (kind === 'diamond') {
    g.moveTo(x, y - s * 1.1);
    g.quadraticCurveTo(x + s * 0.35, y - s * 0.35, x + s * 0.85, y);
    g.quadraticCurveTo(x + s * 0.35, y + s * 0.35, x, y + s * 1.1);
    g.quadraticCurveTo(x - s * 0.35, y + s * 0.35, x - s * 0.85, y);
    g.quadraticCurveTo(x - s * 0.35, y - s * 0.35, x, y - s * 1.1);
  } else if (kind === 'spade') {
    g.moveTo(x, y - s * 1.05);
    g.bezierCurveTo(x + s * 1.5, y - s * 0.05, x + s * 0.95, y + s * 0.95, x + s * 0.1, y + s * 0.45);
    g.lineTo(x + s * 0.4, y + s * 1.05);
    g.lineTo(x - s * 0.4, y + s * 1.05);
    g.lineTo(x - s * 0.1, y + s * 0.45);
    g.bezierCurveTo(x - s * 0.95, y + s * 0.95, x - s * 1.5, y - s * 0.05, x, y - s * 1.05);
  } else {
    const leaf = (cx, cy) => {
      g.moveTo(cx + s * 0.44, cy);
      g.arc(cx, cy, s * 0.44, 0, Math.PI * 2);
    };
    leaf(x, y - s * 0.5);
    leaf(x - s * 0.52, y + s * 0.18);
    leaf(x + s * 0.52, y + s * 0.18);
    g.moveTo(x - s * 0.12, y);
    g.lineTo(x + s * 0.12, y);
    g.lineTo(x + s * 0.42, y + s * 1.05);
    g.lineTo(x - s * 0.42, y + s * 1.05);
    g.closePath();
  }
}

/** Heart shape used for the black heart, which Fluent draws invisible on dark themes. */
export function blackHeart(g) {
  withShadow(g, () => {
    g.beginPath();
    suitPath(g, 'heart', 64, 62, 40);
    g.fillStyle = radial(g, 48, 40, 4, 64, 64, 60, [
      [0, '#7a8396'],
      [1, '#2a2f3a'],
    ]);
    g.fill();
  });
  g.beginPath();
  suitPath(g, 'heart', 64, 62, 40);
  g.strokeStyle = 'rgba(214,224,238,0.7)';
  g.lineWidth = 3;
  g.stroke();
  g.beginPath();
  g.ellipse(46, 40, 13, 8, -0.6, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fill();
}

/* ───────────── progress bar ───────────── */

/** Progress bar pieces (left cap / middle / right cap), joined edge to edge. */
export function bar(g, part, on) {
  const size = 128;
  const top = 38;
  const height = 52;
  const radius = height / 2;
  const path = () => {
    g.beginPath();
    if (part === 'l') {
      g.moveTo(size, top);
      g.lineTo(10 + radius, top);
      g.arc(10 + radius, top + radius, radius, -Math.PI / 2, Math.PI / 2, true);
      g.lineTo(size, top + height);
    } else if (part === 'r') {
      g.moveTo(0, top);
      g.lineTo(size - 10 - radius, top);
      g.arc(size - 10 - radius, top + radius, radius, -Math.PI / 2, Math.PI / 2);
      g.lineTo(0, top + height);
    } else {
      g.rect(0, top, size, height);
    }
    g.closePath();
  };
  path();
  g.fillStyle = on
    ? vertical(g, top, top + height, '#8af7cf', '#3ccf98', '#16875c')
    : vertical(g, top, top + height, '#4a5262', '#3a414e');
  g.fill();
  g.save();
  path();
  g.clip();
  if (on) {
    g.fillStyle = vertical(g, top + 5, top + 18, 'rgba(255,255,255,0.55)', 'rgba(255,255,255,0.05)');
    g.fillRect(0, top + 5, size, 13);
  } else {
    // inset shadow so the empty track reads as a groove
    g.fillStyle = vertical(g, top, top + 16, 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0)');
    g.fillRect(0, top, size, 16);
    g.fillStyle = vertical(
      g,
      top + height - 10,
      top + height,
      'rgba(255,255,255,0)',
      'rgba(255,255,255,0.12)',
    );
    g.fillRect(0, top + height - 10, size, 10);
  }
  g.restore();
}

/* ───────────── flags ───────────── */

const FLAG = { x: 6, y: 24, w: 116, h: 80 };

function star(g, cx, cy, outer, inner, rotation) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = rotation + (i * Math.PI) / 5;
    g.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
  }
  g.closePath();
  g.fill();
}

const FLAGS = {
  turkey(g) {
    g.fillStyle = '#e30a17';
    g.fillRect(FLAG.x, FLAG.y, FLAG.w, FLAG.h);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(50, 64, 22, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#e30a17';
    g.beginPath();
    g.arc(56, 64, 17.6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    star(g, 79, 64, 11, 4.4, Math.PI);
  },
  germany(g) {
    ['#000000', '#dd0000', '#ffce00'].forEach((color, index) => {
      g.fillStyle = color;
      g.fillRect(FLAG.x, FLAG.y + (FLAG.h / 3) * index, FLAG.w, FLAG.h / 3 + 1);
    });
  },
  spain(g) {
    g.fillStyle = '#aa151b';
    g.fillRect(FLAG.x, FLAG.y, FLAG.w, FLAG.h);
    g.fillStyle = '#f1bf00';
    g.fillRect(FLAG.x, FLAG.y + FLAG.h / 4, FLAG.w, FLAG.h / 2);
  },
  france(g) {
    ['#0055a4', '#ffffff', '#ef4135'].forEach((color, index) => {
      g.fillStyle = color;
      g.fillRect(FLAG.x + (FLAG.w / 3) * index, FLAG.y, FLAG.w / 3 + 1, FLAG.h);
    });
  },
  russia(g) {
    ['#ffffff', '#0039a6', '#d52b1e'].forEach((color, index) => {
      g.fillStyle = color;
      g.fillRect(FLAG.x, FLAG.y + (FLAG.h / 3) * index, FLAG.w, FLAG.h / 3 + 1);
    });
  },
  brazil(g) {
    g.fillStyle = '#009c3b';
    g.fillRect(FLAG.x, FLAG.y, FLAG.w, FLAG.h);
    g.fillStyle = '#ffdf00';
    g.beginPath();
    g.moveTo(64, FLAG.y + 9);
    g.lineTo(FLAG.x + FLAG.w - 10, 64);
    g.lineTo(64, FLAG.y + FLAG.h - 9);
    g.lineTo(FLAG.x + 10, 64);
    g.closePath();
    g.fill();
    g.fillStyle = '#002776';
    g.beginPath();
    g.arc(64, 64, 18, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(64, 84, 23, Math.PI * 1.22, Math.PI * 1.78);
    g.stroke();
  },
  'united-kingdom'(g) {
    const { x, y, w, h } = FLAG;
    g.fillStyle = '#012169';
    g.fillRect(x, y, w, h);
    g.lineCap = 'butt';
    const diagonal = (width, color) => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + w, y + h);
      g.moveTo(x + w, y);
      g.lineTo(x, y + h);
      g.stroke();
    };
    diagonal(15, '#ffffff');
    diagonal(5, '#c8102e');
    g.fillStyle = '#ffffff';
    g.fillRect(x, 64 - 12, w, 24);
    g.fillRect(64 - 12, y, 24, h);
    g.fillStyle = '#c8102e';
    g.fillRect(x, 64 - 7, w, 14);
    g.fillRect(64 - 7, y, 14, h);
  },
};

/** Waving flag with a fabric sheen. */
export function flag(g, country) {
  const path = () => roundRect(g, FLAG.x, FLAG.y, FLAG.w, FLAG.h, 16);
  withShadow(g, () => {
    path();
    g.fillStyle = '#000';
    g.fill();
  });
  g.save();
  path();
  g.clip();
  FLAGS[country](g);
  // fabric folds
  const folds = g.createLinearGradient(FLAG.x, 0, FLAG.x + FLAG.w, 0);
  folds.addColorStop(0, 'rgba(255,255,255,0.16)');
  folds.addColorStop(0.3, 'rgba(0,0,0,0.1)');
  folds.addColorStop(0.55, 'rgba(255,255,255,0.14)');
  folds.addColorStop(0.8, 'rgba(0,0,0,0.12)');
  folds.addColorStop(1, 'rgba(255,255,255,0.08)');
  g.fillStyle = folds;
  g.fillRect(FLAG.x, FLAG.y, FLAG.w, FLAG.h);
  g.fillStyle = vertical(g, FLAG.y, FLAG.y + 36, 'rgba(255,255,255,0.22)', 'rgba(255,255,255,0)');
  g.fillRect(FLAG.x, FLAG.y, FLAG.w, 36);
  g.restore();
  path();
  g.strokeStyle = 'rgba(0,0,0,0.25)';
  g.lineWidth = 2;
  g.stroke();
}

/* ───────────── playing cards ───────────── */

export const CARD_SUIT_KINDS = Object.freeze([
  ['s', 'spade', '#20242d'],
  ['h', 'heart', '#e0304c'],
  ['d', 'diamond', '#e0304c'],
  ['c', 'club', '#20242d'],
]);

/**
 * Full playing card (blackjack, high-low): big rank in the corner and a large
 * suit, sized so the rank reads at Discord's inline emoji size.
 */
export function playingCard(g, rank, kind, color) {
  const path = () => roundRect(g, 18, 4, 92, 120, 14);
  withShadow(g, () => {
    path();
    g.fillStyle = vertical(g, 4, 124, '#ffffff', '#e9edf3');
    g.fill();
  });
  path();
  g.strokeStyle = 'rgba(40,48,64,0.28)';
  g.lineWidth = 2.5;
  g.stroke();
  const ink = color === '#20242d' ? ['#3a4150', '#141821'] : ['#ff5a72', '#c81f3c'];
  g.save();
  g.fillStyle = vertical(g, 8, 70, ink[0], ink[1]);
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const ten = rank === '10';
  g.font = `800 ${ten ? 50 : 62}px Inter`;
  if (ten) {
    // two narrow digits so "10" fits the same column as a single rank
    g.save();
    g.translate(64, 62);
    g.scale(0.82, 1);
    g.fillText(rank, 0, 0);
    g.restore();
  } else g.fillText(rank, 64, 64);
  g.restore();
  g.save();
  g.fillStyle = vertical(g, 70, 118, ink[0], ink[1]);
  g.beginPath();
  suitPath(g, kind, 64, 92, 21);
  g.fill();
  g.restore();
}

/** Face-down card in the house colours. */
export function cardBack(g) {
  const path = () => roundRect(g, 18, 4, 92, 120, 14);
  withShadow(g, () => {
    path();
    g.fillStyle = vertical(g, 4, 124, '#2fbf8a', '#0e5c43');
    g.fill();
  });
  g.save();
  path();
  g.clip();
  g.strokeStyle = 'rgba(210,255,236,0.22)';
  g.lineWidth = 3;
  for (let k = -140; k < 140; k += 14) {
    g.beginPath();
    g.moveTo(k, 0);
    g.lineTo(k + 128, 128);
    g.moveTo(k + 128, 0);
    g.lineTo(k, 128);
    g.stroke();
  }
  g.restore();
  roundRect(g, 28, 14, 72, 100, 9);
  g.strokeStyle = 'rgba(234,255,246,0.75)';
  g.lineWidth = 3;
  g.stroke();
  drawCoin(g, 64, 64, 22, { shadow: false });
  path();
  g.strokeStyle = 'rgba(8,40,30,0.5)';
  g.lineWidth = 2.5;
  g.stroke();
}
