import { PHASE_ICONS, stats } from '@mintora/core';
import { economyReport } from '@mintora/core/monetary/report.js';
import { card, select, tabsRow, view } from '@mintora/discord-ui';
import { panelGrid } from '@mintora/discord-ui/canvas/index.js';
import { AttachmentBuilder } from 'discord.js';
import { defineCommand } from '../../framework/define.js';
import { economyFooter } from '../../lib/ui.js';

export const CONCEPTS = [
  'supply',
  'treasury',
  'cpi',
  'rate',
  'confidence',
  'phase',
  'gdp',
  'gini',
  'printing',
];

function tabs(ctx, active) {
  return tabsRow(
    [
      { key: 'overview', label: ctx.t('economy:report.tab_overview'), emoji: '🏛️' },
      { key: 'history', label: ctx.t('economy:report.tab_history'), emoji: '🖨️' },
    ],
    active,
    (key) => ctx.id('tab', key),
  );
}

function conceptSelect(ctx) {
  return select({
    id: ctx.id('learn'),
    placeholder: `📚 ${ctx.t('common:learn_more')}`,
    options: CONCEPTS.map((key) => ({
      label: ctx.t(`economy:concepts.${key}.title`),
      value: key,
      emoji: ctx.t(`economy:concepts.${key}.emoji`),
    })),
  });
}

export async function overviewView(ctx, { image = true } = {}) {
  const { t, f } = ctx;
  const report = await economyReport();
  const { state, latest } = report;
  const files = [];
  const body = [];
  if (image && report.history.length >= 2) {
    // Every line ends on the live value printed above it, and its change is
    // measured over the same window the line shows (first point → live).
    const first = report.history[0];
    const live = {
      totalSupply: state.totalSupply,
      treasury: state.treasury,
      cpi: state.cpi,
      policyRate: state.policyRate,
    };
    const points = (selector) => [
      ...report.history.map((row) => ({ x: row.takenAt, y: selector(row) })),
      { x: Date.now(), y: selector(live) },
    ];
    const windowChange = (selector) => {
      const from = Number(selector(first));
      return from > 0 ? Number(selector(live)) / from - 1 : 0;
    };
    const png = await panelGrid({
      panels: [
        {
          title: t('economy:report.supply'),
          value: f.money(state.totalSupply, { compact: true }),
          change: windowChange((row) => row.totalSupply),
          points: points((row) => row.totalSupply),
          color: '#3eb489',
        },
        {
          title: t('economy:report.treasury'),
          value: f.money(state.treasury, { compact: true }),
          change: windowChange((row) => row.treasury),
          points: points((row) => row.treasury),
          color: '#5b8cff',
        },
        {
          title: t('economy:report.cpi'),
          value: f.dec(state.cpi),
          change: windowChange((row) => row.cpi),
          points: points((row) => row.cpi),
          color: '#f39c12',
        },
        {
          title: t('economy:report.rate'),
          value: `${f.fixed(state.policyRate)}%`,
          change: windowChange((row) => row.policyRate),
          points: points((row) => row.policyRate),
          color: '#ff6b9a',
        },
      ],
    });
    files.push(new AttachmentBuilder(png, { name: 'economy.png' }));
    body.push({
      gallery: [
        {
          url: 'attachment://economy.png',
          description: t('economy:report.title', { bot: ctx.brand.botName }),
        },
      ],
    });
  }
  body.push(
    [
      `🖨️ **${t('economy:report.supply')}** · ${f.money(state.totalSupply, { compact: 'auto' })} ${report.supplyChange30d ? `(${f.delta(report.supplyChange30d, { icons: false })} / 30${t('common:units.d')})` : ''}`,
      `🏛️ **${t('economy:report.treasury')}** · ${f.money(state.treasury, { compact: 'auto' })} · ${t('economy:report.reserve', { pct: f.pct(state.reserve, true), health: f.fixed(state.health) })}`,
      `👥 **${t('economy:report.circulating')}** · ${f.money(report.circulating, { compact: 'auto' })}`,
      `🛒 **${t('economy:report.cpi')}** · ${f.dec(state.cpi)} (${f.delta(latest?.inflation7d ?? report.cpiChange)} / 7${t('common:units.d')})`,
      `📊 **${t('economy:report.rate')}** · ${t('economy:report.rate_value', { policy: f.fixed(report.rates.policy), deposit: f.fixed(report.rates.deposit), loan: f.fixed(report.rates.loanBase) })}`,
      `🤝 **${t('economy:report.confidence')}** · ${f.dec(state.confidence)} / 100 ${f.bar(state.confidence, 100, 8)}`,
      `🏭 **${t('economy:report.gdp')}** · ${f.compact(latest?.gdp ?? 0)} · ${t('economy:report.velocity')} ${f.fixed(latest?.velocity ?? 0)}`,
      `⚖️ **${t('economy:report.gini')}** · ${f.fixed(latest?.gini ?? 0)} · 👤 ${f.num(report.activeUsers24h)} ${t('economy:report.active')}`,
    ].join('\n'),
  );
  body.push(`-# ${t(`economy:report.phase_hint.${state.phase}`)}`);
  if (report.staleHours !== null && report.staleHours > 2)
    body.push(`-# ⚠️ ${t('economy:report.stale', { updated: f.rel(latest.takenAt) })}`);
  stats.incStat(null, ctx.userId, 'economy_views', 1).catch(() => {});
  return view(
    card({
      accent: 'economy',
      icon: '🏛️',
      title: t('economy:report.title', { bot: ctx.brand.botName }),
      subtitle: t('economy:report.subtitle', {
        icon: PHASE_ICONS[state.phase],
        phase: t(`common:phases.${state.phase}`),
        updated: latest ? f.rel(latest.takenAt) : '—',
      }),
      body,
      rows: [[conceptSelect(ctx)], tabs(ctx, 'overview')],
      footer: economyFooter(ctx),
    }),
    { files },
  );
}

export async function historyView(ctx) {
  const { t, f } = ctx;
  const report = await economyReport({ hours: 24 });
  const lines = report.events.map((event) => {
    const icon =
      event.kind === 'burn' || event.kind === 'auto_burn'
        ? '🔥'
        : event.kind === 'genesis'
          ? '🌱'
          : event.kind === 'expansion'
            ? '👥'
            : '🖨️';
    const impact =
      event.cpiAfter && event.cpiBefore && event.cpiAfter !== event.cpiBefore
        ? ` · 🛒 ${f.delta(event.cpiAfter / event.cpiBefore - 1, { icons: false })}`
        : '';
    return `${icon} ${f.ts(event.createdAt, 'd')} · **${t(`economy:report.kinds.${event.kind}`)}** ${f.money(event.amount, { compact: 'auto' })}${impact}${event.reason ? `\n-# ${event.reason.slice(0, 90)}` : ''}`;
  });
  return view(
    card({
      accent: 'economy',
      icon: '🖨️',
      title: t('economy:report.history_title'),
      subtitle: t('economy:report.history_subtitle'),
      body: [lines.join('\n') || t('common:none'), '---', `-# ${t('economy:report.history_hint')}`],
      rows: [[conceptSelect(ctx)], tabs(ctx, 'history')],
      footer: economyFooter(ctx),
    }),
  );
}

export function conceptView(ctx, key) {
  const { t } = ctx;
  return view(
    card({
      accent: 'info',
      icon: t(`economy:concepts.${key}.emoji`),
      title: t(`economy:concepts.${key}.title`),
      body: [t(`economy:concepts.${key}.body`, { currency: ctx.brand.currencyName })],
    }),
    { ephemeral: true },
  );
}

export default defineCommand({
  name: 'economy',
  module: 'economy',
  async run(ctx) {
    await ctx.defer();
    return ctx.reply(await overviewView(ctx));
  },
  components: {
    async tab(ctx) {
      await ctx.defer();
      return ctx.update(ctx.args[0] === 'history' ? await historyView(ctx) : await overviewView(ctx));
    },
    async learn(ctx) {
      return ctx.reply(conceptView(ctx, ctx.values[0]));
    },
    async refresh(ctx) {
      await ctx.defer();
      return ctx.update(await overviewView(ctx));
    },
  },
});
