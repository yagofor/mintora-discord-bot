import { users, ValidationError } from '@mintora/core';
import {
  bailPrice,
  CRIMES,
  commitCrime,
  createHeist,
  HEIST_ROLES,
  heistChance,
  payBail,
  rob,
} from '@mintora/core/crime/index.js';
import { price } from '@mintora/core/monetary/index.js';
import { alert, button, card, select, view } from '@mintora/discord-ui';
import { defineCommand, o } from '../../framework/define.js';
import { economyFooter, progressLines } from '../../lib/ui.js';

const ROLE_EMOJI = { hacker: '💻', driver: '🏎️', muscle: '💪', lookout: '👀' };

export async function crimeHub(ctx) {
  const { t, f } = ctx;
  const user = await users.getUser(ctx.userId);
  const jailed = users.isJailed(user);
  const lines = CRIMES.map((crime) => {
    const locked = user.level < crime.level && !(user.prestige > 0);
    return `${crime.emoji} **${t(`crime:crimes.${crime.key}.name`)}** · ${locked ? `🔒 ${t('common:level')} ${crime.level}` : `${t('crime:chance', { pct: f.pct(crime.chance, true) })} · ${f.money(price(crime.reward[0]))}–${f.money(price(crime.reward[1]))} · ⚡${crime.energy}`}`;
  });
  return view(
    card({
      accent: 'crime',
      icon: '🦹',
      title: t('crime:title'),
      subtitle: jailed ? t('crime:jailed_until', { until: f.rel(user.jailedUntil) }) : t('crime:subtitle'),
      body: [lines.join('\n'), `-# ${t('crime:hint')}`],
      rows: jailed
        ? [
            [
              button({
                id: ctx.id('bail'),
                label: t('crime:bail', { price: f.money(bailPrice(user)) }),
                emoji: '🔓',
                style: 'primary',
              }),
            ],
          ]
        : [
            [
              select({
                id: ctx.id('do'),
                placeholder: t('crime:choose'),
                options: CRIMES.filter((crime) => user.level >= crime.level || user.prestige > 0).map(
                  (crime) => ({
                    label: t(`crime:crimes.${crime.key}.name`),
                    description: t(`crime:crimes.${crime.key}.desc`),
                    value: crime.key,
                    emoji: crime.emoji,
                  }),
                ),
              }),
            ],
          ],
      footer: economyFooter(ctx),
    }),
  );
}

function crimeResult(ctx, result) {
  const { t, f } = ctx;
  const lines = [t(`crime:crimes.${result.crime}.${result.success ? 'success' : 'fail'}`)];
  if (result.reward > 0n) lines.push(`💰 +${f.money(result.reward)}`);
  if (result.fine > 0n) lines.push(`🧾 ${t('crime:fined', { amount: f.money(result.fine) })}`);
  if (result.jailedUntil) lines.push(`🚔 ${t('crime:jailed', { until: f.rel(result.jailedUntil) })}`);
  return view(
    card({
      accent: result.success ? 'success' : 'danger',
      icon: result.success ? '💰' : '🚨',
      title: t(result.success ? 'crime:success_title' : 'crime:fail_title'),
      body: [lines.join('\n'), progressLines(ctx, result.xp).join('\n') || null],
      rows: [[button({ id: ctx.id('hub'), label: t('crime:again'), emoji: '🦹' })]],
      footer: economyFooter(ctx),
    }),
  );
}

export function heistView(ctx, session, { ended = false } = {}) {
  const { t, f } = ctx;
  const state = session.state;
  const crew = state.crew ?? [];
  const lines = crew.map(
    (member) => `${ROLE_EMOJI[member.role]} <@${member.userId}> · ${t(`crime:heist.roles.${member.role}`)}`,
  );
  if (ended || session.status !== 'active') {
    const success = state.success;
    return view(
      card({
        accent: success ? 'success' : 'danger',
        icon: success ? '💰' : '🚨',
        title: t(success ? 'crime:heist.won' : 'crime:heist.lost'),
        body: [
          lines.join('\n'),
          '---',
          success
            ? t('crime:heist.loot', {
                loot: f.money(BigInt(state.loot ?? 0)),
                share: f.money(BigInt(state.share ?? 0)),
              })
            : t('crime:heist.caught'),
        ],
      }),
      { mentions: { users: crew.map((member) => member.userId) } },
    );
  }
  return view(
    card({
      accent: 'crime',
      icon: '🏦',
      title: t('crime:heist.title'),
      subtitle: t('crime:heist.subtitle', { starts: f.rel(new Date(state.startsAt)) }),
      body: [
        t('crime:heist.intro'),
        '---',
        lines.join('\n'),
        `🎲 ${t('crime:heist.chance', { pct: f.pct(heistChance(crew), true) })} · 👥 ${crew.length}/6`,
        `-# ${t('crime:heist.hint')}`,
      ],
      rows: [
        HEIST_ROLES.map((role) =>
          button({
            id: `heist:join:0:${session.id}:${role}`,
            label: t(`crime:heist.roles.${role}`),
            emoji: ROLE_EMOJI[role],
          }),
        ),
        [
          button({
            id: `heist:go:${session.userId}:${session.id}`,
            label: t('crime:heist.start'),
            emoji: '🚀',
            style: 'danger',
            disabled: crew.length < 3,
          }),
        ],
      ],
    }),
  );
}

export function robResult(ctx, result) {
  const { t, f } = ctx;
  const target = `<@${result.target.id}>`;
  let body;
  if (result.padlock) body = t('crime:rob.padlock', { target, fine: f.money(result.fine) });
  else if (result.success) body = t('crime:rob.success', { target, amount: f.money(result.stolen) });
  else body = t('crime:rob.fail', { target, fine: f.money(result.fine) });
  const lines = [body];
  if (result.jailedUntil) lines.push(`🚔 ${t('crime:jailed', { until: f.rel(result.jailedUntil) })}`);
  if (result.insured > 0n) lines.push(`☂️ ${t('crime:rob.insured', { amount: f.money(result.insured) })}`);
  return view(
    card({
      accent: result.success ? 'success' : 'danger',
      icon: result.success ? '🦹' : '🚨',
      title: t(result.success ? 'crime:rob.success_title' : 'crime:rob.fail_title'),
      body: [lines.join('\n'), progressLines(ctx, result.xp).join('\n') || null],
      footer: economyFooter(ctx),
    }),
  );
}

export default [
  defineCommand({
    name: 'crime',
    module: 'crime',
    guards: { level: 10 },
    async run(ctx) {
      return ctx.reply(await crimeHub(ctx));
    },
    components: {
      async hub(ctx) {
        return ctx.update(await crimeHub(ctx));
      },
      async do(ctx) {
        const result = await commitCrime({
          userId: ctx.userId,
          crimeKey: ctx.values[0],
          operationId: ctx.interaction.id,
        });
        return ctx.update(crimeResult(ctx, result));
      },
      async bail(ctx) {
        const result = await payBail({ userId: ctx.userId, operationId: ctx.interaction.id });
        await ctx.update(await crimeHub(ctx));
        return ctx.followUp(
          view(alert('success', ctx.t('crime:bail_paid', { amount: ctx.f.money(result.amount) })), {
            ephemeral: true,
          }),
        );
      },
    },
  }),
  defineCommand({
    name: 'rob',
    module: 'crime',
    guards: { level: 10, notJailed: true, feature: 'crime' },
    options: [o.user('user', { required: true })],
    async run(ctx) {
      const target = ctx.userOption('user', true);
      if (target.bot) throw new ValidationError('errors:bot_target');
      if (ctx.guildConfig?.disabledModules?.includes('pvp'))
        throw new ValidationError('common:module_disabled_guild');
      await users.ensureUser(target);
      const result = await rob({
        robberId: ctx.userId,
        targetId: target.id,
        operationId: ctx.interaction.id,
        guildId: ctx.guildId,
      });
      return ctx.reply(robResult(ctx, result));
    },
  }),
  defineCommand({
    name: 'heist',
    module: 'heist',
    guards: { level: 30, notJailed: true, guildOnly: true, feature: 'heist' },
    options: [o.string('role', { required: true, choices: HEIST_ROLES })],
    async run(ctx) {
      const session = await createHeist({
        leaderId: ctx.userId,
        role: ctx.str('role', true),
        guildId: ctx.guildId,
        channelId: ctx.interaction.channelId,
      });
      return ctx.reply(heistView(ctx, session));
    },
  }),
];
