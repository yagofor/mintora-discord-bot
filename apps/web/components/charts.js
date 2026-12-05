'use client';

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const axis = { stroke: '#8b93a1', fontSize: 11, tickLine: false, axisLine: false };
const tooltip = {
  contentStyle: { background: '#16191e', border: '1px solid #2a2f37', borderRadius: 8, color: '#e8ebef' },
  labelStyle: { color: '#8b93a1' },
};

/**
 * Number formatting inside the client (functions cannot be passed from
 * server components). `unit`: number | compact | decimal | percent | money.
 */
function formatterFor(unit, locale = 'en', symbol = 'Ⓜ') {
  const tag = locale === 'tr' ? 'tr-TR' : 'en-US';
  const compact = new Intl.NumberFormat(tag, { notation: 'compact', maximumSignificantDigits: 4 });
  const decimal = new Intl.NumberFormat(tag, { maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(tag, { style: 'percent', maximumFractionDigits: 2 });
  switch (unit) {
    case 'money':
      return (value) => `${symbol} ${compact.format(value)}`;
    case 'compact':
      return (value) => compact.format(value);
    case 'percent':
      return (value) => percent.format(value);
    case 'decimal':
      return (value) => decimal.format(value);
    default:
      return (value) => new Intl.NumberFormat(tag).format(value);
  }
}

/** Area chart over time. `data`: [{ label, value }] with plain numbers. */
export function TrendChart({
  data,
  color = '#3eb489',
  height = 220,
  unit = 'number',
  locale = 'en',
  symbol,
}) {
  const format = formatterFor(unit, locale, symbol);
  const id = `fill-${color.slice(1)}-${unit}`;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.35} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="#2a2f37" vertical={false} />
        <XAxis dataKey="label" {...axis} minTickGap={32} />
        <YAxis {...axis} width={64} tickFormatter={format} domain={['auto', 'auto']} />
        <Tooltip {...tooltip} formatter={(value) => format(value)} />
        <Area
          type="monotone"
          dataKey="value"
          stroke={color}
          strokeWidth={2}
          fill={`url(#${id})`}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Bar chart. `data`: [{ label, value }]. */
export function BarsChart({ data, color = '#5b8cff', height = 220, unit = 'number', locale = 'en', symbol }) {
  const format = formatterFor(unit, locale, symbol);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="#2a2f37" vertical={false} />
        <XAxis dataKey="label" {...axis} minTickGap={8} />
        <YAxis {...axis} width={56} tickFormatter={format} />
        <Tooltip {...tooltip} formatter={(value) => format(value)} cursor={{ fill: '#1c2026' }} />
        <Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Tiny trend line for tables and tiles (no axes). `points`: plain numbers. */
export function Sparkline({ points = [], color, height = 36, width = 120 }) {
  if (points.length < 2) return <div style={{ height, width }} className="border-b border-line/60" />;
  const stroke = color ?? (points.at(-1) >= points[0] ? '#3ecf8e' : '#ff6b6b');
  const data = points.map((value, index) => ({ index, value }));
  const id = `spark-${stroke.slice(1)}`;
  // at least a ±4 % band, so a 1 % move looks like 1 % and not a cliff
  let min = Math.min(...points);
  let max = Math.max(...points);
  const band = Math.max(Math.abs(max) * 0.08, 1e-6);
  if (max - min < band) {
    const mid = (max + min) / 2;
    min = mid - band / 2;
    max = mid + band / 2;
  }
  return (
    <div style={{ height, width }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 2, right: 0, bottom: 2, left: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={0.3} />
              <stop offset="100%" stopColor={stroke} stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={[min, max]} />
          <Area
            type="monotone"
            dataKey="value"
            stroke={stroke}
            strokeWidth={2}
            fill={`url(#${id})`}
            isAnimationActive={false}
            dot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
