import { JOB_MAP, RANK_XP } from '@mintora/core/content/jobs.js';
import { getItem, itemLabel } from '@mintora/core/items/index.js';
import { SYMPTOM_EMOJI } from '@mintora/core/minigames/content.js';
import { ORDER_ITEMS } from '@mintora/core/minigames/index.js';
import { button, card, row, view } from '@mintora/discord-ui';
import { economyFooter, progressLines } from '../lib/ui.js';

const ARROWS = { up: '⬆️', right: '➡️', down: '⬇️', left: '⬅️' };
const ORDER_EMOJI = { coffee: '☕', croissant: '🥐', juice: '🧃', donut: '🍩', tea: '🍵' };
const CROPS = ['🍅', '🌽', '🥕', '🍓', '🥔'];

export const jobName = (t, key) => t(`work:jobs.${key}.name`);
export const rankName = (t, rank) => t(`work:ranks.${rank}`);

function header(ctx, data, extra) {
  const job = JOB_MAP.get(data.job);
  return {
    accent: 'work',
    icon: job.emoji,
    title: ctx.t('work:shift.title', { job: jobName(ctx.t, job.key) }),
    subtitle: `${rankName(ctx.t, data.rank)} · ⚡ −${data.energy}${extra ? ` · ${extra}` : ''}`,
  };
}

const act = (ctx, session, action) => ctx.id('act', session.id, action);

/** Renders the current mini-game state as a Components V2 card. */
export function gameView(ctx, session) {
  const { t } = ctx;
  const data = session.state;
  const s = data.state;
  const base = header(ctx, data);
  switch (data.game) {
    case 'route': {
      if (s.phase === 'show') {
        return view(
          card({
            ...base,
            body: [
              t('work:games.route.memorize'),
              `# ${s.seq.map((d) => ARROWS[d]).join(' ')}`,
              `-# ${t('work:games.route.hint')}`,
            ],
            rows: [
              [
                button({
                  id: act(ctx, session, 'ready'),
                  label: t('work:games.route.ready'),
                  emoji: '✅',
                  style: 'success',
                }),
              ],
            ],
          }),
        );
      }
      const entered = s.input.map((d) => ARROWS[d]).join(' ') || '…';
      return view(
        card({
          ...base,
          body: [t('work:games.route.enter', { done: s.input.length, total: s.seq.length }), `## ${entered}`],
          rows: [
            ['left', 'up', 'down', 'right'].map((d) =>
              button({ id: act(ctx, session, `dir:${d}`), emoji: ARROWS[d], style: 'primary' }),
            ),
          ],
        }),
      );
    }
    case 'order': {
      const wanted = Object.entries(s.order)
        .map(([item, qty]) => `${qty}× ${ORDER_EMOJI[item]}`)
        .join('  ');
      const tray =
        ORDER_ITEMS.flatMap((item) =>
          Array.from({ length: s.tray[item] ?? 0 }, () => ORDER_EMOJI[item]),
        ).join('') || '—';
      return view(
        card({
          ...base,
          body: [`${t('work:games.order.customer')}\n## ${wanted}`, `${t('work:games.order.tray')}: ${tray}`],
          rows: [
            ORDER_ITEMS.map((item) =>
              button({ id: act(ctx, session, `add:${item}`), emoji: ORDER_EMOJI[item] }),
            ),
            [
              button({ id: act(ctx, session, 'clear'), label: t('work:games.order.clear'), emoji: '🗑️' }),
              button({
                id: act(ctx, session, 'serve'),
                label: t('work:games.order.serve'),
                emoji: '✅',
                style: 'success',
              }),
            ],
          ],
        }),
      );
    }
    case 'bughunt':
    case 'diagnosis':
    case 'audit':
    case 'arbitrage':
      return quizView(ctx, session, base);
    case 'minegrid': {
      const rows = [];
      for (let r = 0; r < 4; r++) {
        rows.push(
          row(
            ...Array.from({ length: 5 }, (_, c) => {
              const index = r * 5 + c;
              const tile = s.tiles[index];
              const shown = s.revealed.includes(index);
              const emoji = !shown
                ? '⬛'
                : tile.type === 'cave'
                  ? '💥'
                  : tile.type === 'rock'
                    ? '🪨'
                    : (getItem(tile.item)?.emoji ?? '❔');
              return button({
                id: act(ctx, session, `dig:${index}`),
                emoji,
                disabled: shown,
                style: shown && tile.type === 'ore' ? 'success' : 'secondary',
              });
            }),
          ),
        );
      }
      const found =
        s.revealed
          .filter((i) => s.tiles[i].type === 'ore')
          .map((i) => getItem(s.tiles[i].item)?.emoji)
          .join('') || '—';
      return view(
        card({
          ...base,
          body: [
            t('work:games.minegrid.intro', { picks: s.picks - s.revealed.length }),
            `${t('work:games.minegrid.haul')}: ${found}`,
          ],
          rows: [
            ...rows,
            [
              button({
                id: act(ctx, session, 'cashout'),
                label: t('work:games.minegrid.cashout'),
                emoji: '💰',
                style: 'success',
              }),
            ],
          ],
        }),
      );
    }
    case 'harvest': {
      const crop = CROPS[(data.seed ?? 0) % CROPS.length];
      const rows = [];
      for (let r = 0; r < 4; r++) {
        rows.push(
          row(
            ...Array.from({ length: 5 }, (_, c) => {
              const index = r * 5 + c;
              const picked = s.picked.includes(index);
              const wrong = s.wrong.includes(index);
              const tile = s.tiles[index];
              const emoji = picked
                ? '✅'
                : wrong
                  ? '❌'
                  : tile === 'ripe'
                    ? crop
                    : tile === 'rotten'
                      ? '🟫'
                      : '🟩';
              return button({ id: act(ctx, session, `pick:${index}`), emoji, disabled: picked || wrong });
            }),
          ),
        );
      }
      return view(
        card({
          ...base,
          body: [
            t('work:games.harvest.intro', { crop }),
            `-# ${t('work:games.harvest.progress', { picked: s.picked.length, wrong: s.wrong.length })}`,
          ],
          rows: [
            ...rows,
            [
              button({
                id: act(ctx, session, 'done'),
                label: t('work:games.harvest.done'),
                emoji: '🧺',
                style: 'success',
              }),
            ],
          ],
        }),
      );
    }
    case 'fishing': {
      if (s.phase === 'cast') {
        return view(
          card({
            ...base,
            body: [t('work:games.fishing.cast_intro'), '# 🌊🌊🌊🌊🌊'],
            rows: [
              [
                button({
                  id: act(ctx, session, 'cast'),
                  label: t('work:games.fishing.cast'),
                  emoji: '🎣',
                  style: 'primary',
                }),
              ],
            ],
          }),
        );
      }
      return fishingWaitView(ctx, session, false);
    }
    case 'rhythm': {
      const round = s.hits.length;
      const target = s.targets[round];
      return view(
        card({
          ...base,
          body: [
            t('work:games.rhythm.intro', { round: round + 1, total: s.targets.length }),
            `-# ${'🪵'.repeat(s.hits.filter(Boolean).length) || '…'}`,
          ],
          rows: [
            Array.from({ length: 5 }, (_, i) =>
              button({
                id: act(ctx, session, `hit:${i}:${round}`),
                emoji: i === target ? '🪓' : '🌲',
                style: i === target ? 'success' : 'secondary',
              }),
            ),
          ],
        }),
      );
    }
    default:
      return view(card({ ...base, body: ['…'] }));
  }
}

export function fishingWaitView(ctx, session, bite) {
  const { t } = ctx;
  const base = header(ctx, session.state);
  return view(
    card({
      ...base,
      accent: bite ? 'success' : 'work',
      body: bite
        ? [`# 🐟 ${t('work:games.fishing.bite')}`]
        : [t('work:games.fishing.waiting'), '# 🌊🌊🎣🌊🌊'],
      rows: [
        [
          button({
            id: act(ctx, session, 'reel'),
            label: t('work:games.fishing.reel'),
            emoji: '🪝',
            style: bite ? 'success' : 'secondary',
          }),
        ],
      ],
    }),
  );
}

function quizView(ctx, session, base) {
  const { t, f } = ctx;
  const data = session.state;
  const s = data.state;
  const index = s.answers.length;
  const round = s.rounds[index];
  const progress = t('work:games.round', { round: index + 1, total: s.rounds.length });
  let body;
  let buttons;
  if (data.game === 'bughunt') {
    body = [
      t('work:games.bughunt.question'),
      `\`\`\`js\n${round.lines.map((line, i) => `${i + 1} │ ${line}`).join('\n')}\n\`\`\``,
    ];
    buttons = round.lines.map((_, i) =>
      button({ id: act(ctx, session, `pick:${i}:${index}`), label: String(i + 1), style: 'primary' }),
    );
  } else if (data.game === 'diagnosis') {
    body = [
      t('work:games.diagnosis.question'),
      `## ${round.symptoms.map((symptom) => `${SYMPTOM_EMOJI[symptom]} ${t(`work:symptoms.${symptom}`)}`).join(' · ')}`,
    ];
    buttons = round.options.map((key) =>
      button({
        id: act(ctx, session, `pick:${key}:${index}`),
        label: t(`work:diseases.${key}`),
        style: 'primary',
      }),
    );
  } else if (data.game === 'audit') {
    const letters = ['A', 'B', 'C', 'D'];
    body = [
      t('work:games.audit.question'),
      round.lines
        .map(
          (line, i) =>
            `**${letters[i]})** ${t(`work:audit.${line.label}`)}: \`${f.num(line.a)} × ${line.b} = ${f.num(line.c)}\``,
        )
        .join('\n'),
    ];
    buttons = round.lines.map((_, i) =>
      button({ id: act(ctx, session, `pick:${i}:${index}`), label: letters[i], style: 'primary' }),
    );
  } else {
    body = [
      t('work:games.arbitrage.question'),
      round.offers
        .map(
          (offer, i) =>
            `**${i + 1})** ${itemLabel(getItem(offer.item), t)} — ${t('work:games.arbitrage.offer', { buy: f.num(offer.buy), sell: f.num(offer.sell) })}`,
        )
        .join('\n'),
    ];
    buttons = round.offers.map((_, i) =>
      button({ id: act(ctx, session, `pick:${i}:${index}`), label: String(i + 1), style: 'primary' }),
    );
  }
  return view(card({ ...base, subtitle: `${base.subtitle} · ${progress}`, body, rows: [buttons] }));
}

/** Shift result card. */
export function resultView(ctx, result, { energy } = {}) {
  const { t, f } = ctx;
  const job = JOB_MAP.get(result.job);
  const lines = [
    `${t('work:result.score')}: ${f.bar(result.score, 1, 10)} **${Math.round(result.score * 100)}%** (×${f.fixed(0.6 + result.score)})`,
  ];
  if (result.gross > 0n || job.type === 'service') {
    lines.push(
      `💵 ${t('work:result.gross')} ${f.money(result.gross)} · 🧾 ${t('work:result.tax')} ${f.money(result.tax)} · ${t('work:result.net')} **${f.money(result.net)}**`,
    );
    if (result.capped) lines.push(`-# ⚠️ ${t('work:result.capped')}`);
  }
  const items = Object.entries(result.items ?? {});
  if (items.length) {
    const value = items.reduce((sum, [key, qty]) => sum + Number(getItem(key)?.sellValue ?? 0) * qty, 0);
    lines.push(
      `📦 ${t('work:result.haul')}: ${items.map(([key, qty]) => `${getItem(key)?.emoji ?? '❔'}×${qty}`).join('  ')}`,
    );
    lines.push(
      `-# ${t('work:result.haul_value', { value: f.money(BigInt(Math.round(value * (ctx.cpiFactor ?? 1)))) })}`,
    );
  }
  if (result.toolDurability !== undefined && result.toolDurability !== null) {
    lines.push(
      result.toolBroken
        ? `💔 ${t('work:result.tool_broken')}`
        : `🧰 ${t('work:result.durability', { left: result.toolDurability })}`,
    );
  }
  const next = result.nextRankXp;
  const rankLine = result.rankUp
    ? `🎉 **${t('work:result.promoted', { rank: rankName(t, result.rank) })}**`
    : `📈 ${t('work:result.job_xp', { xp: result.jobXp })} · ${rankName(t, result.rank)} ${next ? `${f.bar(result.rankXp - RANK_XP[result.rank], next - RANK_XP[result.rank], 8)} ${f.num(result.rankXp)}/${f.num(next)}` : ''}`;
  const rows = [
    [
      button({ id: ctx.id('again'), label: t('work:result.again'), emoji: '🔁', style: 'primary' }),
      button({ id: ctx.id('quick'), label: t('work:result.quick'), emoji: '⚡' }),
      items.length
        ? button({
            id: `market:sellhaul:${ctx.userId}`,
            label: t('work:result.sell'),
            emoji: '🏪',
            style: 'success',
          })
        : null,
    ],
  ];
  return view(
    card({
      accent: result.score >= 0.7 ? 'success' : 'work',
      icon: job.emoji,
      title: t(result.quick ? 'work:result.quick_title' : 'work:result.title', { job: jobName(t, job.key) }),
      body: [lines.join('\n'), '---', [rankLine, ...progressLines(ctx, result.xp)].join('\n')],
      rows,
      footer: energy !== undefined ? `⚡ ${energy} · ${economyFooter(ctx)}` : economyFooter(ctx),
    }),
  );
}
