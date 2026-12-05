import { card, view } from './layout.js';
import { NEWS_ICONS, newsHeadline } from './support.js';

/**
 * Full economy news articles. A news row keeps the headline key + params and
 * the figures of the moment (`data`); the article adds a lead, an analysis,
 * the market impact, what it means for players and an analyst quote — all
 * from the `news:articles.*` templates, so every language gets the same
 * story.
 */

const CATEGORIES = {
  mint: 'monetary',
  burn: 'monetary',
  expansion: 'monetary',
  phase: 'economy',
  stock: 'markets',
  sector: 'markets',
  ipo: 'markets',
  gold: 'markets',
  record: 'casino',
  lottery: 'casino',
  contract: 'city',
  season: 'community',
  event: 'community',
};

const POSITIVE = new Set([
  'burn',
  'expansion',
  'phase_boom',
  'phase_expansion',
  'sector_good',
  'dividend',
  'ipo',
  'jackpot',
  'lottery',
  'contract',
  'season',
]);
const NEGATIVE = new Set(['mint', 'phase_recession', 'phase_crisis', 'sector_bad', 'halt']);
const QUOTES = 5;
const ANALYSTS = 6;

/** Template family of a news row. */
export function articleKind(item) {
  const data = item.data ?? {};
  if (!Object.keys(data).length) return 'generic';
  switch (item.kind) {
    case 'mint':
    case 'burn':
    case 'expansion':
    case 'ipo':
    case 'lottery':
    case 'contract':
    case 'season':
      return item.kind;
    case 'phase':
      return `phase_${item.params?.to ?? 'stable'}`;
    case 'sector':
      return item.headlineKey.includes('.bad.') ? 'sector_bad' : 'sector_good';
    case 'stock':
      return item.headlineKey.endsWith('halt')
        ? 'halt'
        : item.headlineKey.endsWith('dividend')
          ? 'dividend'
          : 'generic';
    case 'record':
      return item.headlineKey.endsWith('jackpot') ? 'jackpot' : 'generic';
    default:
      return 'generic';
  }
}

const big = (value) => {
  try {
    return BigInt(String(value ?? 0).split('.')[0]);
  } catch {
    return 0n;
  }
};

/** Formatted template variables for an article. */
function variables({ t, f }, item) {
  const data = item.data ?? {};
  const params = item.params ?? {};
  const money = (value) => f.money(big(value), { compact: 'auto' });
  const precise = (value) => f.money(big(value));
  const signedPct = (fraction) => `${fraction >= 0 ? '+' : '−'}${f.pct(Math.abs(fraction), true)}`;
  const vars = {
    headline: newsHeadline({ t, f }, item),
    amount: params.amount !== undefined ? money(params.amount) : '',
    pct: f.fixed(params.pct ?? data.pct ?? 0),
    inflation:
      params.inflation !== undefined ? f.fixed(params.inflation) : f.pct(data.inflation7d ?? 0, true),
    reason: data.reason || t('news:no_reason'),
    name: data.name ?? params.name ?? '',
    ticker: data.ticker ?? item.ticker ?? '',
    sector: data.sector ? t(`stocks:sectors.${data.sector}`) : '',
    supplyBefore: precise(data.supplyBefore),
    supplyAfter: precise(data.supplyAfter),
    referenceSupply: precise(data.referenceSupply),
    cpi: f.fixed(data.cpi ?? 0),
    cpiBefore: f.fixed(data.cpiBefore ?? 0),
    cpiAfter: f.fixed(data.cpiAfter ?? 0),
    cpiLongRun: f.fixed(data.cpiLongRun ?? 0),
    confidence: f.fixed(data.confidence ?? 0),
    confidenceBefore: f.fixed(data.confidenceBefore ?? 0),
    confidenceAfter: f.fixed(data.confidenceAfter ?? 0),
    rate: f.pct((data.rate ?? 0) / 100, true),
    rateBefore: f.pct((data.rateBefore ?? 0) / 100, true),
    rateAfter: f.pct((data.rateAfter ?? 0) / 100, true),
    reserve: f.pct(data.reserve ?? 0, true),
    active: f.num(data.activeUsers ?? 0),
    multiplier: f.fixed(data.multiplier ?? 1),
    shock: f.pct(data.stockShock ?? 0, true),
    gold: signedPct(data.goldChange ?? 0),
    move: signedPct(data.move ?? 0),
    from: f.fixed(data.from ?? 0),
    to: f.fixed(data.to ?? 0),
    haltMinutes: f.num(data.haltMinutes ?? 10),
    impact: f.pct(Math.abs(data.impact ?? item.impact ?? 0), true),
    price: f.fixed(data.price ?? 0),
    perShare: f.fixed(data.perShare ?? 0),
    holders: f.num(data.holders ?? 0),
    yield: f.pct(data.yield ?? 0, true),
    shares: f.num(data.shares ?? 0),
    ends: data.endsAt ? f.ts(new Date(data.endsAt), 'R') : '—',
    game: data.game ? t(`casino:games.${data.game}`) : '',
    bet: money(data.bet),
    user: data.user || params.user ? `<@${data.user ?? params.user}>` : t('news:a_player'),
    tickets: f.num(data.tickets ?? 0),
    winnerTickets: f.num(data.winnerTickets ?? 0),
    round: data.round ?? '',
    item: data.item ? t(`items:${data.item}.name`) : '',
    participants: f.num(data.participants ?? 0),
    buff: data.buff ? t(`news:effects.${data.buff}`) : '',
    season: data.season ?? params.season ?? '',
  };
  return vars;
}

/** Key figures per template family: [labelKey, value]. */
const FIGURES = {
  mint: (v) => [
    ['supply', `${v.supplyBefore} → **${v.supplyAfter}**`],
    ['cpi', `${v.cpiBefore} → **${v.cpiAfter}** → ${v.cpiLongRun}`],
    ['confidence', `${v.confidenceBefore} → **${v.confidenceAfter}**`],
    ['rate', `${v.rateBefore} → **${v.rateAfter}**`],
  ],
  burn: (v) => [
    ['supply', `${v.supplyBefore} → **${v.supplyAfter}**`],
    ['confidence', `${v.confidenceBefore} → **${v.confidenceAfter}**`],
  ],
  expansion: (v) => [
    ['supply', `${v.supplyBefore} → **${v.supplyAfter}**`],
    ['reference', v.referenceSupply],
    ['cpi', v.cpi],
  ],
  phase: (v) => [
    ['cpi', v.cpi],
    ['inflation', v.inflation],
    ['confidence', v.confidence],
    ['rate', v.rate],
    ['reserve', v.reserve],
    ['income', `×${v.multiplier}`],
  ],
  halt: (v) => [
    ['price', `${v.from} → **${v.to}** (${v.move})`],
    ['halt', `${v.haltMinutes}′`],
  ],
  sector: (v) => [
    ['company', `${v.name} · \`${v.ticker}\``],
    ['sector', v.sector],
    ['price', v.price],
  ],
  dividend: (v) => [
    ['per_share', v.perShare],
    ['holders', v.holders],
    ['yield', v.yield],
  ],
  ipo: (v) => [
    ['price', v.price],
    ['offered', v.shares],
    ['ends', v.ends],
  ],
  jackpot: (v) => [
    ['game', v.game],
    ['prize', `**${v.amount}**`],
    ['bet', v.bet],
  ],
  lottery: (v) => [
    ['pot', `**${v.amount}**`],
    ['tickets', v.tickets],
    ['winner_tickets', v.winnerTickets],
  ],
  contract: (v) => [
    ['item', v.item],
    ['participants', v.participants],
    ['bonus', `${v.buff} ×${v.multiplier}`],
  ],
  season: (v) => [['season', v.season]],
};

const familyOf = (kind) =>
  kind.startsWith('phase_') ? 'phase' : kind.startsWith('sector_') ? 'sector' : kind;

/** Article parts (used by Discord cards and the web landing page). */
export function newsArticle({ t, f }, item) {
  const kind = articleKind(item);
  const vars = variables({ t, f }, item);
  const optional = (part) => {
    const key = `news:articles.${kind}.${part}`;
    return t.exists?.(key) === false ? null : t(key, vars);
  };
  const tone =
    (item.impact ?? 0) > 0.001 || POSITIVE.has(kind)
      ? 'positive'
      : (item.impact ?? 0) < -0.001 || NEGATIVE.has(kind)
        ? 'negative'
        : 'neutral';
  const seed = Number(item.id ?? 0);
  const figures = (FIGURES[familyOf(kind)]?.(vars) ?? []).filter(
    ([, value]) => value !== '' && value !== undefined,
  );
  return {
    kind,
    icon: NEWS_ICONS[item.kind] ?? '📰',
    category: t(`news:categories.${CATEGORIES[item.kind] ?? 'general'}`),
    importance: Math.max(1, Math.min(3, item.importance ?? 1)),
    headline: vars.headline,
    lead: kind === 'generic' ? null : t(`news:articles.${kind}.lead`, vars),
    body: kind === 'generic' ? null : optional('body'),
    impact: kind === 'generic' ? null : optional('impact'),
    tip: kind === 'generic' ? null : optional('tip'),
    figures: figures.map(([label, value]) => [t(`news:figures.${label}`), value]),
    quote:
      kind === 'generic'
        ? null
        : {
            text: t(`news:quotes.${tone}.q${(seed % QUOTES) + 1}`),
            by: t(`news:analysts.a${(seed % ANALYSTS) + 1}`),
          },
  };
}

const IMPORTANCE_MARKS = { 1: '◽', 2: '🔸', 3: '🔴' };

/** Full article card. */
export function newsArticleCard(i18n, item, { rows = [], footer } = {}) {
  const { t, f } = i18n;
  const article = newsArticle(i18n, item);
  const meta = [
    `${IMPORTANCE_MARKS[article.importance]} ${t(`news:importance.${article.importance}`)}`,
    article.category,
    f.ts(item.createdAt ?? new Date(), 'R'),
  ].join(' · ');
  const figures = article.figures.length
    ? [
        `### ${t('news:sections.figures')}`,
        ...article.figures.map(([label, value]) => `▸ ${label} · ${value}`),
      ].join('\n')
    : null;
  return card({
    accent: 'news',
    icon: article.icon,
    title: article.headline,
    subtitle: meta,
    body: [
      article.lead,
      figures ? '---' : null,
      figures,
      figures && article.body ? '   ' : null,
      article.body,
      article.impact ? `**${t('news:sections.impact')}** · ${article.impact}` : null,
      article.tip ? `> 💡 **${t('news:sections.tip')}**\n> ${article.tip}` : null,
      article.quote ? `-# 🗣️ “${article.quote.text}” — ${article.quote.by}` : null,
    ],
    rows,
    footer: footer ?? t('news:footer'),
  });
}

export const newsArticleView = (i18n, item, options = {}) =>
  view(newsArticleCard(i18n, item, options), {
    mentions: { users: [] },
    ephemeral: Boolean(options.ephemeral),
  });
