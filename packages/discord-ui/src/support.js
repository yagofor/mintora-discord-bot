import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVENT_PRIZES } from '@mintora/core/content/live-events.js';
import { reward } from '@mintora/core/monetary/index.js';
import { LOCALE_META, SUPPORTED_LOCALES } from '@mintora/i18n';
import { button, row, select } from './components.js';
import { cid } from './ids.js';
import { card, view } from './layout.js';

/** Brand banner shown at the top of the support-server rules panel. */
export const BRAND_BANNER = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'assets',
  'brand',
  'banner.png',
);

/**
 * "Read in another language" menu for public support-server posts. Picking a
 * language answers privately with the same post in that language
 * (`support:xlate:0:<target>[:<id>]`, handled by the bot).
 */
export function translateSelect(t, target, id) {
  return select({
    id: id === undefined ? cid('support', 'xlate', '0', target) : cid('support', 'xlate', '0', target, id),
    placeholder: t('support:panels.translate'),
    options: SUPPORTED_LOCALES.map((locale) => ({
      label: LOCALE_META[locale].native,
      value: locale,
      emoji: LOCALE_META[locale].flag,
    })),
  });
}

/**
 * Giveaway and live-event cards for the support server. They only need a
 * translator / formatter, so the worker (REST) and the bot render the same
 * message.
 */

const prizeText = ({ t, f }, prize = {}) =>
  [
    prize.coins ? f.money(reward(prize.coins)) : null,
    prize.item ? `${prize.qty ?? 1}× ${t(`items:${prize.item}.name`)}` : null,
  ]
    .filter(Boolean)
    .join(' + ');

/** Title of a giveaway: automatic ones are re-translated, staff ones keep their own title. */
function giveawayTitle({ t }, giveaway) {
  const kind = giveaway.requirements?.kind;
  if (giveaway.auto && kind) {
    const key = `support:giveaways.titles.${kind}`;
    const value = t(key, { milestone: giveaway.requirements?.milestone ?? '' });
    if (value && value !== key) return value;
  }
  return giveaway.title;
}

/**
 * Giveaway post. The public copy carries a "read in another language" menu;
 * `ephemeral` renders the private translated copy (information only).
 */
export function giveawayView(i18n, giveaway, { ping = null, translate = true, ephemeral = false } = {}) {
  const { t, f } = i18n;
  const requirements = giveaway.requirements ?? {};
  const ended = giveaway.status !== 'running';
  const winners = giveaway.winners ?? [];
  const lines = [
    `🎁 **${prizeText(i18n, giveaway.prize)}** · ${t('support:giveaways.winners', { count: giveaway.winnersCount })}`,
    ended
      ? `🏁 ${t('support:giveaways.ended', { when: f.rel(giveaway.endsAt) })}`
      : `⏰ ${t('support:giveaways.ends', { when: f.rel(giveaway.endsAt) })}`,
    `👥 ${t('support:giveaways.entries', { count: f.num(giveaway.entriesCount ?? 0) })}`,
    requirements.minLevel > 1 || requirements.minAccountDays
      ? `-# ${t('support:giveaways.requirements', { level: requirements.minLevel ?? 1, days: requirements.minAccountDays ?? 0 })}`
      : null,
  ];
  if (ended) {
    lines.push(
      '---',
      winners.length
        ? `🏆 ${winners.map((entry) => `<@${entry.userId}>`).join(' · ')}`
        : t('support:giveaways.no_entries'),
    );
  } else lines.push(`-# ${t('support:giveaways.booster_hint')}${ping ? ` · <@&${ping}>` : ''}`);
  const actions = ephemeral
    ? []
    : [
        ended
          ? [
              button({
                id: cid('giveaway', 'reroll', '0', giveaway.id),
                label: t('support:giveaways.reroll'),
                emoji: '🔁',
              }),
            ]
          : [
              button({
                id: cid('giveaway', 'join', '0', giveaway.id),
                label: t('support:giveaways.join'),
                emoji: '🎉',
                style: 'success',
              }),
            ],
      ];
  if (translate) actions.push([translateSelect(t, 'giveaway', giveaway.id)]);
  return view(
    card({
      accent: ended ? 'neutral' : 'giveaway',
      icon: '🎉',
      title: giveawayTitle(i18n, giveaway),
      body: lines,
      rows: actions,
    }),
    {
      ephemeral,
      mentions: {
        users: ended && !ephemeral ? winners.map((entry) => entry.userId) : [],
        roles: ping && !ended && !ephemeral ? [ping] : [],
      },
    },
  );
}

const winnersLine = ({ f }, winners = []) =>
  winners
    .map(
      (entry, index) =>
        `${f.rank(index + 1)} <@${entry.userId}>${entry.amount && entry.amount !== '0' ? ` · ${f.money(BigInt(entry.amount))}` : ''}`,
    )
    .join('\n');

function body(i18n, event) {
  const { t, f } = i18n;
  const state = event.state;
  const ended = event.status !== 'running';
  const id = event.id;
  switch (event.type) {
    case 'trivia': {
      const answers = state.order.map((answer) => t(`events:trivia.${state.question}.a${answer}`));
      const rows = ended
        ? []
        : [
            row(
              ...answers.slice(0, 2).map((label, index) =>
                button({
                  id: cid('liveevent', 'answer', '0', id, index),
                  label: label.slice(0, 80),
                  style: 'primary',
                }),
              ),
            ),
            row(
              ...answers.slice(2).map((label, index) =>
                button({
                  id: cid('liveevent', 'answer', '0', id, index + 2),
                  label: label.slice(0, 80),
                  style: 'primary',
                }),
              ),
            ),
          ];
      const lines = [
        `### ${t(`events:trivia.${state.question}.q`)}`,
        `-# ${t('events:prizes', { prizes: EVENT_PRIZES.trivia.map((value) => f.money(reward(value))).join(' / ') })}`,
      ];
      if (ended)
        lines.push(
          `✅ ${t(`events:trivia.${state.question}.a${state.correct}`)}`,
          winnersLine(i18n, state.winners) || t('events:nobody'),
        );
      return { icon: '❓', title: t('events:types.trivia'), lines, rows };
    }
    case 'math':
    case 'wordhunt': {
      const lines =
        event.type === 'math'
          ? [`# \`${state.problem}\``, `-# ${t('events:math_hint')}`]
          : [
              `# \`${state.scrambled.toUpperCase()}\``,
              `-# ${t('events:word_hint', { letters: state.scrambled.length })}`,
            ];
      lines.push(
        `-# ${t('events:prizes', { prizes: EVENT_PRIZES[event.type].map((value) => f.money(reward(value))).join(' / ') })}`,
      );
      if (ended)
        lines.push(
          `✅ ${event.type === 'math' ? state.answer : state.word}`,
          winnersLine(i18n, state.winners) || t('events:nobody'),
        );
      return {
        icon: event.type === 'math' ? '🧮' : '🔤',
        title: t(`events:types.${event.type}`),
        lines,
        rows: ended
          ? []
          : [
              row(
                button({
                  id: cid('liveevent', 'ask', '0', id),
                  label: t('events:answer'),
                  emoji: '✏️',
                  style: 'primary',
                }),
              ),
            ],
      };
    }
    case 'chest':
      return {
        icon: '🧰',
        title: t('events:types.chest'),
        lines: state.openedBy
          ? [
              t('events:chest_opened', {
                user: `<@${state.openedBy}>`,
                amount: f.money(BigInt(state.amount ?? 0)),
              }),
            ]
          : [t('events:chest_body')],
        rows: ended
          ? []
          : [
              row(
                button({
                  id: cid('liveevent', 'open', '0', id),
                  label: t('events:chest_open'),
                  emoji: '🗝️',
                  style: 'success',
                }),
              ),
            ],
      };
    case 'boss': {
      const lines = [
        `# ${state.emoji} ${t(`events:bosses.${state.boss}`)}`,
        `❤️ ${f.bar(state.hp, state.maxHp, 12)} ${f.num(state.hp)}/${f.num(state.maxHp)}`,
        `-# ${t('events:boss_hint', { pool: f.money(reward(EVENT_PRIZES.boss)) })} · ⚔️ ${f.num(state.hits)}`,
      ];
      if (ended) {
        const results = event.results ?? {};
        lines.push(
          '---',
          results.defeated ? t('events:boss_defeated') : t('events:boss_escaped'),
          winnersLine(i18n, (results.winners ?? []).slice(0, 10)) || '',
        );
      }
      return {
        icon: '⚔️',
        title: t('events:types.boss'),
        lines,
        rows: ended
          ? []
          : [
              row(
                button({
                  id: cid('liveevent', 'hit', '0', id),
                  label: t('events:attack'),
                  emoji: '⚔️',
                  style: 'danger',
                }),
              ),
            ],
      };
    }
    case 'prediction': {
      const lines = [
        `# ${state.emoji} ${state.ticker} · ${f.money(BigInt(Math.round(state.startPrice)))}`,
        t('events:prediction_body', { when: f.rel(event.endsAt) }),
      ];
      if (ended) {
        const results = event.results ?? {};
        lines.push(
          '---',
          t(`events:prediction_${results.outcome ?? 'flat'}`, {
            price: f.money(BigInt(Math.round(results.endPrice ?? state.startPrice))),
          }),
          t('events:prediction_winners', { count: (results.winners ?? []).length }),
        );
      }
      return {
        icon: '📈',
        title: t('events:types.prediction'),
        lines,
        rows: ended
          ? []
          : [
              row(
                button({
                  id: cid('liveevent', 'vote', '0', id, 'up'),
                  label: t('events:higher', { count: state.votes.up }),
                  emoji: '📈',
                  style: 'success',
                }),
                button({
                  id: cid('liveevent', 'vote', '0', id, 'down'),
                  label: t('events:lower', { count: state.votes.down }),
                  emoji: '📉',
                  style: 'danger',
                }),
              ),
            ],
      };
    }
    case 'auction': {
      const highest = state.highest ? BigInt(state.highest) : null;
      const lines = [
        `# 🔨 ${t(`items:${state.item}.name`)}`,
        highest
          ? t('events:auction_highest', { amount: f.money(highest), user: `<@${state.bidder}>` })
          : t('events:auction_start', { amount: f.money(BigInt(state.startBid)) }),
        `-# ${t('events:auction_hint')} · ${ended ? '' : f.rel(event.endsAt)}`,
      ];
      if (ended)
        lines.push(
          '---',
          state.bidder
            ? t('events:auction_won', { user: `<@${state.bidder}>`, amount: f.money(highest) })
            : t('events:nobody'),
        );
      return {
        icon: '🔨',
        title: t('events:types.auction'),
        lines,
        rows: ended
          ? []
          : [
              row(
                button({
                  id: cid('liveevent', 'bid', '0', id),
                  label: t('events:bid'),
                  emoji: '💰',
                  style: 'success',
                }),
              ),
            ],
      };
    }
    case 'effect':
      return {
        icon: '✨',
        title: t('events:types.effect'),
        lines: [
          t(`events:effects.${state.effect}`, { multiplier: state.multiplier }),
          t('events:effect_until', { when: f.rel(event.endsAt) }),
        ],
        rows: [],
      };
    default:
      return { icon: '🎮', title: event.type, lines: [], rows: [] };
  }
}

/**
 * Live event post. The public copy carries a "read in another language"
 * menu; `ephemeral` renders the private translated copy (information only —
 * the buttons stay on the public post).
 */
export function liveEventView(i18n, event, { ping = null, translate = true, ephemeral = false } = {}) {
  const content = body(i18n, event);
  const ended = event.status !== 'running';
  if (ping && !ended && !ephemeral) content.lines.push(`-# <@&${ping}>`);
  const rows = ephemeral ? [] : [...(content.rows ?? [])];
  if (translate) rows.push([translateSelect(i18n.t, 'event', event.id)]);
  return view(
    card({
      accent: ended ? 'neutral' : 'event',
      icon: content.icon,
      title: content.title,
      subtitle: ended ? i18n.t('events:over') : i18n.t('events:ends', { when: i18n.f.rel(event.endsAt) }),
      body: content.lines.filter((line) => line !== null && line !== ''),
      rows,
    }),
    { ephemeral, mentions: { users: [], roles: ping && !ended && !ephemeral ? [ping] : [] } },
  );
}

/* ───────────────────────────── live channels ───────────────────────────── */

export const NEWS_ICONS = Object.freeze({
  mint: '🖨️',
  burn: '🔥',
  expansion: '👥',
  phase: '🌦️',
  stock: '📈',
  sector: '🏭',
  ipo: '🔔',
  lottery: '🎟️',
  contract: '📜',
  record: '🏆',
  gold: '🥇',
  event: '🎉',
  season: '🎆',
});

/** Formats headline params (bigint → money, numbers → rounded) and translates the headline. */
export function newsHeadline({ t, f }, item) {
  const params = { ...item.params };
  for (const [key, value] of Object.entries(params)) {
    if (key === 'amount' || key === 'prize' || key === 'pool')
      params[key] = f.money(BigInt(String(value).split('.')[0]), { compact: 'auto' });
    else if (typeof value === 'number')
      params[key] = Math.abs(value) < 100 ? value.toFixed(1) : f.num(Math.round(value));
    else if (key === 'phase' || key === 'from' || key === 'to') params[key] = t(`common:phases.${value}`);
    else if (key === 'user') params[key] = `<@${value}>`;
  }
  const key = item.headlineKey.includes(':') ? item.headlineKey : item.headlineKey.replace('.', ':');
  return t(key, params);
}

export function newsCard(i18n, item) {
  return view(
    card({
      accent: 'news',
      icon: NEWS_ICONS[item.kind] ?? '📰',
      title: newsHeadline(i18n, item),
      footer: i18n.f.ts(item.createdAt ?? new Date(), 'f'),
    }),
    { mentions: { users: [] } },
  );
}

export function liveLeaderboardCard(
  { t, f },
  { networth = [], level = [], weekly = [] },
  updatedAt = new Date(),
) {
  const lines = (entries, format) =>
    entries.map((entry) => `${f.rank(entry.rank)} <@${entry.userId}> · ${format(entry)}`).join('\n') || '—';
  return view(
    card({
      accent: 'level',
      icon: '🏆',
      title: t('support:live.leaderboard_title'),
      body: [
        `**💎 ${t('progress:leaderboard.boards.networth')}**\n${lines(networth.slice(0, 10), (entry) => f.money(BigInt(entry.value), { compact: 'auto' }))}`,
        `**⭐ ${t('progress:leaderboard.boards.level')}**\n${lines(level.slice(0, 5), (entry) => `${entry.value}${entry.prestige ? ` · P${entry.prestige}` : ''}`)}`,
        `**📅 ${t('progress:leaderboard.boards.weekly')}**\n${lines(weekly.slice(0, 5), (entry) => f.money(BigInt(entry.value), { compact: 'auto' }))}`,
      ],
      footer: t('support:live.updated', { when: f.rel(updatedAt) }),
    }),
    { mentions: { users: [] } },
  );
}

export function dailyReportCard({ t, f }, report) {
  const { state } = report;
  return view(
    card({
      accent: 'economy',
      icon: '📊',
      title: t('support:live.report_title'),
      body: [
        {
          fields: [
            [t('support:live.report.supply'), f.money(state.totalSupply, { compact: 'auto' })],
            [t('support:live.report.cpi'), `${f.fixed(state.cpi)} (${f.delta(report.cpiChange)})`],
            [
              t('support:live.report.rate'),
              `${f.pct(state.policyRate / 100, true)} / ${t('support:live.report.day')}`,
            ],
            [t('support:live.report.treasury'), f.money(report.system?.treasury ?? 0n, { compact: 'auto' })],
            [t('support:live.report.phase'), t(`common:phases.${state.phase}`)],
          ],
          inline: true,
        },
      ],
      footer: f.ts(new Date(), 'D'),
    }),
  );
}

export function statusCard({ t, f }, { shards = [], failing = [] }) {
  const shardLines = shards.map(
    (shard) =>
      `${shard.status === 'ready' ? '🟢' : '🟠'} #${shard.shardId} · ${f.num(shard.guilds)} · ${shard.ping} ms · ${shard.memoryMb} MB · ${f.rel(shard.updatedAt)}`,
  );
  return view(
    card({
      accent: failing.length ? 'warning' : 'success',
      icon: '📟',
      title: t('support:live.status_title'),
      body: [
        shardLines.join('\n') || t('support:live.no_shards'),
        failing.length
          ? `⚠️ ${failing.map((job) => `\`${job.name}\``).join(', ')}`
          : `✅ ${t('support:live.jobs_ok')}`,
      ],
      footer: t('support:live.updated', { when: f.rel(new Date()) }),
    }),
  );
}

/** Discord markdown: changelog `### Added` headings stay readable, long notes are cut. */
function notesBody(text, limit = 3200) {
  const body = String(text ?? '')
    .replace(/^#{3,}\s+/gm, '### ')
    .trim();
  return body.length > limit ? `${body.slice(0, limit).replace(/\n[^\n]*$/, '')}\n…` : body;
}

/**
 * #changelog post for a release. `notes` comes from CHANGELOG.md (see
 * core/support/changelog.js); without notes it falls back to a short line.
 */
export function changelogCard({ t }, version, notes = null, { translate = true, ephemeral = false } = {}) {
  return view(
    card({
      accent: 'brand',
      icon: '🛠️',
      title: t('support:live.changelog_title', { version }),
      subtitle: notes?.date ?? undefined,
      body: [notes?.body ? notesBody(notes.body) : t('support:live.changelog_body')],
      rows: translate ? [[translateSelect(t, 'changelog', version)]] : [],
    }),
    { ephemeral },
  );
}

/**
 * Season results for a server's announcement channel: the podium, the
 * prizes and a pointer to the new season.
 * @param {{ season: number, next: number|null, winners: { rank: number, userId: string, xp: number, coins: string }[] }} result
 */
export function seasonEndCard({ t, f }, { season, next, winners = [] }) {
  const podium = winners.slice(0, 3).map((winner) =>
    t('progress:season.end_winner', {
      rank: f.rank(winner.rank),
      user: `<@${winner.userId}>`,
      xp: f.num(Number(winner.xp)),
      prize: f.money(BigInt(winner.coins ?? 0)),
    }),
  );
  return view(
    card({
      accent: 'level',
      icon: '🏆',
      title: t('progress:season.end_title', { season }),
      body: [
        podium.length ? podium.join('\n') : t('progress:season.end_none'),
        next ? `-# ${t('progress:season.end_next', { season: next })}` : null,
      ],
    }),
  );
}
