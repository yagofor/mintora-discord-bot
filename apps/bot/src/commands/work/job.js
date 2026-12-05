import { items as itemsService, users } from '@mintora/core';
import { JOB_MAP, JOBS, RANK_MULTIPLIER, RANK_XP } from '@mintora/core/content/jobs.js';
import { getItem, itemLabel } from '@mintora/core/items/index.js';
import { allJobProgress, applyJob, jobRequirements, quitJob } from '@mintora/core/jobs/index.js';
import { price, wage } from '@mintora/core/monetary/index.js';
import { alert, button, card, select, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter, mention } from '../../lib/ui.js';
import { jobName, rankName } from '../../work/render.js';

async function context(ctx) {
  const user = await users.getUser(ctx.userId);
  const owned = new Set((await itemsService.getInventory(null, ctx.userId)).map((row) => row.itemKey));
  const progress = await allJobProgress(null, ctx.userId);
  return { user, owned, progress };
}

function jobSelect(ctx, data, active) {
  return select({
    id: ctx.id('view'),
    placeholder: ctx.t('work:job.choose'),
    options: JOBS.map((job) => {
      const req = jobRequirements(data.user, job, data.owned);
      return {
        label: jobName(ctx.t, job.key),
        description: req.ok
          ? ctx.t(`work:jobs.${job.key}.short`)
          : ctx.t('work:job.locked_short', { level: job.level }),
        value: job.key,
        emoji: req.ok ? job.emoji : '🔒',
        default: job.key === active,
      };
    }),
  });
}

export async function jobHome(ctx) {
  const { t, f } = ctx;
  const data = await context(ctx);
  const current = data.user.jobKey ? JOB_MAP.get(data.user.jobKey) : null;
  const body = [];
  if (current) {
    const progress = data.progress.get(current.key) ?? { rank: 0, xp: 0, shifts: 0 };
    const next = RANK_XP[progress.rank + 1];
    body.push(
      [
        `${current.emoji} **${jobName(t, current.key)}** · ${rankName(t, progress.rank)}`,
        next
          ? `${f.bar(progress.xp - RANK_XP[progress.rank], next - RANK_XP[progress.rank], 12)} ${f.num(progress.xp)} / ${f.num(next)} XP`
          : `🏆 ${t('work:job.max_rank')}`,
        `-# ${t('work:job.shifts', { count: progress.shifts })} · ${t(`work:jobs.${current.key}.short`)}`,
      ].join('\n'),
    );
  } else {
    body.push(t('work:job.unemployed'));
  }
  body.push('---', `-# ${t('work:job.hint', { work: mention('work') })}`);
  return view(
    card({
      accent: 'work',
      icon: '📋',
      title: t('work:job.title'),
      subtitle: t('work:job.subtitle'),
      body,
      rows: [
        [jobSelect(ctx, data, current?.key)],
        current
          ? [button({ id: ctx.id('quit'), label: t('work:job.quit'), emoji: '🚪', style: 'danger' })]
          : [],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

export async function jobDetails(ctx, key) {
  const { t, f } = ctx;
  const job = JOB_MAP.get(key);
  const data = await context(ctx);
  const req = jobRequirements(data.user, job, data.owned);
  const progress = data.progress.get(key) ?? { rank: 0, xp: 0, shifts: 0 };
  const earnings =
    job.type === 'production'
      ? t('work:job.produces', {
          items: job.loot
            .slice(0, 6)
            .map(([item]) => getItem(item)?.emoji)
            .join(' '),
        })
      : t('work:job.salary', {
          min: f.money(wage(job.pay * RANK_MULTIPLIER[progress.rank] * 0.6)),
          max: f.money(wage(job.pay * RANK_MULTIPLIER[progress.rank] * 1.6)),
        });
  const requirements = [
    `${req.level ? '✅' : '❌'} ${t('common:level')} ${job.level}`,
    job.diploma
      ? `${req.diploma ? '✅' : '❌'} ${itemLabel(getItem(job.diploma), t)} (${f.money(price(getItem(job.diploma)?.basePrice ?? 0n))})`
      : null,
    job.tool ? `🧰 ${itemLabel(getItem(`${job.tool}_t1`), t)} — ${t('work:job.starter_tool')}` : null,
  ].filter(Boolean);
  const isCurrent = data.user.jobKey === key;
  return view(
    card({
      accent: 'work',
      icon: job.emoji,
      title: jobName(t, key),
      subtitle: `${t(`work:types.${job.type}`)} · ⚡ ${job.energy} · 🎮 ${t(`work:games.${job.minigame}.name`)}`,
      body: [
        t(`work:jobs.${key}.desc`),
        '---',
        `💰 ${earnings}`,
        `📈 ${t('work:job.rank_line', { rank: rankName(t, progress.rank), shifts: progress.shifts })}`,
        `**${t('work:job.requirements')}**\n${requirements.join('\n')}`,
      ],
      rows: [
        [jobSelect(ctx, data, key)],
        [
          button({
            id: ctx.id('apply', key),
            label: isCurrent ? t('work:job.current') : t('work:job.apply'),
            emoji: '✍️',
            style: 'success',
            disabled: isCurrent || !req.ok,
          }),
          button({ id: ctx.id('home'), label: t('common:back'), emoji: '↩️' }),
        ],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

export default defineCommand({
  name: 'job',
  module: 'work',
  async run(ctx) {
    return ctx.reply(await jobHome(ctx));
  },
  components: {
    async open(ctx) {
      return ctx.reply(await jobHome(ctx));
    },
    async home(ctx) {
      return ctx.update(await jobHome(ctx));
    },
    async view(ctx) {
      return ctx.update(await jobDetails(ctx, ctx.values[0]));
    },
    async apply(ctx) {
      const result = await applyJob({ userId: ctx.userId, jobKey: ctx.args[0] });
      await ctx.update(await jobHome(ctx));
      const lines = [ctx.t('work:job.hired', { job: jobName(ctx.t, result.job.key), work: mention('work') })];
      if (result.starterTool)
        lines.push(ctx.t('work:job.got_tool', { tool: itemLabel(getItem(result.starterTool), ctx.t) }));
      return ctx.followUp(
        view(alert('success', ctx.t('work:job.hired_title'), lines.join('\n')), { ephemeral: true }),
      );
    },
    async quit(ctx) {
      await quitJob({ userId: ctx.userId });
      return ctx.update(await jobHome(ctx));
    },
  },
});
