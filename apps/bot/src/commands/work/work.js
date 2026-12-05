import { createLogger, monetary, sessions, users } from '@mintora/core';
import { JOB_MAP } from '@mintora/core/content/jobs.js';
import { playShift, startShift } from '@mintora/core/jobs/index.js';
import { button, card, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { economyFooter, mention } from '../../lib/ui.js';
import { fishingWaitView, gameView, jobName, resultView } from '../../work/render.js';

const log = createLogger('work');

async function energyNow(userId) {
  const user = await users.getUser(userId);
  const state = users.energyOf(user);
  return `${state.energy}/${state.max}`;
}

function noJobView(ctx) {
  return view(
    card({
      accent: 'work',
      icon: '💼',
      title: ctx.t('work:nojob.title'),
      body: [ctx.t('work:nojob.body', { job: mention('job') })],
      rows: [
        [
          button({
            id: `job:open:${ctx.userId}`,
            label: ctx.t('work:nojob.button'),
            emoji: '📋',
            style: 'primary',
          }),
        ],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

/** Intro card: start the mini-game or take a quick shift. */
export function introView(ctx, session) {
  const { t } = ctx;
  const data = session.state;
  const job = JOB_MAP.get(data.job);
  return view(
    card({
      accent: 'work',
      icon: job.emoji,
      title: t('work:shift.title', { job: jobName(t, job.key) }),
      subtitle: t('work:shift.subtitle', { energy: data.energy }),
      body: [t(`work:games.${data.game}.rules`), `-# ${t('work:shift.score_hint')}`],
      rows: [
        [
          button({
            id: ctx.id('play', session.id),
            label: t('work:shift.start'),
            emoji: '▶️',
            style: 'success',
          }),
        ],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

async function begin(ctx, { quick = false, update = false } = {}) {
  const user = await users.getUser(ctx.userId);
  if (!user.jobKey) return update ? ctx.update(noJobView(ctx)) : ctx.reply(noJobView(ctx));
  const started = await startShift({
    userId: ctx.userId,
    quick,
    operationId: ctx.interaction.id,
    guildId: ctx.guildId,
    channelId: ctx.interaction.channelId,
  });
  ctx.cpiFactor = monetary.monetarySnapshot().cpi / 100;
  const payload = started.quick
    ? resultView(ctx, started.result, { energy: await energyNow(ctx.userId) })
    : introView(ctx, started.session);
  return update ? ctx.update(payload) : ctx.reply(payload);
}

/** Fishing: edit the message when the fish bites (timer in this shard). */
function scheduleBite(ctx, session) {
  const delay = Math.max(500, session.state.state.biteAt - Date.now());
  setTimeout(async () => {
    try {
      const current = await sessions.getSession(null, session.id);
      if (current?.status !== 'active' || current.state.state.phase !== 'waiting') return;
      await ctx.interaction.editReply(fishingWaitView(ctx, current, true));
    } catch (error) {
      log.debug({ err: error }, 'bite edit failed');
    }
  }, delay).unref?.();
}

export default defineCommand({
  name: 'work',
  module: 'work',
  guards: { notJailed: true },
  async run(ctx) {
    return begin(ctx);
  },
  components: {
    async play(ctx) {
      const session = await sessions.requireActiveSession(null, ctx.args[0], {
        userId: ctx.userId,
        kind: 'work',
      });
      return ctx.update(gameView(ctx, session));
    },
    async act(ctx) {
      const [sessionId, ...parts] = ctx.args;
      // The last part of quiz/rhythm actions is the round number (keeps ids unique between rounds).
      const raw = parts.join(':');
      const action = /^(pick|hit):[^:]+:\d+$/.test(raw) ? raw.replace(/:\d+$/, '') : raw;
      const step = await playShift({
        userId: ctx.userId,
        sessionId,
        action,
        now: ctx.interaction.createdTimestamp,
        guildId: ctx.guildId,
      });
      if (!step.done) {
        await ctx.update(gameView(ctx, step.session));
        if (step.session.state.game === 'fishing' && action === 'cast') scheduleBite(ctx, step.session);
        return null;
      }
      ctx.cpiFactor = monetary.monetarySnapshot().cpi / 100;
      return ctx.update(resultView(ctx, step.result, { energy: await energyNow(ctx.userId) }));
    },
    async again(ctx) {
      return begin(ctx, { update: true });
    },
    async quick(ctx) {
      return begin(ctx, { quick: true, update: true });
    },
  },
});
