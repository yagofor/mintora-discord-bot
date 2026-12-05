import { button, card, select, view } from '@mintora/discord-ui';
import { defineCommand, o } from '../../framework/define.js';
import { economyFooter, mention } from '../../lib/ui.js';

/** Help topics → commands shown on each page. */
export const HELP_TOPICS = Object.freeze({
  start: { emoji: '🧭', commands: ['start', 'daily', 'work', 'bank', 'shop', 'help'] },
  money: { emoji: '🏛️', commands: ['economy', 'news', 'tax'] },
  work: { emoji: '💼', commands: ['work', 'job', 'energy', 'explore'] },
  market: { emoji: '🏪', commands: ['market', 'craft', 'contracts', 'inventory', 'use'] },
  bank: { emoji: '🏦', commands: ['bank', 'deposit', 'withdraw', 'pay', 'loan', 'insurance'] },
  invest: { emoji: '💹', commands: ['stocks', 'gold'] },
  casino: { emoji: '🎰', commands: ['casino', 'lottery', 'scratch', 'fair'] },
  progress: {
    emoji: '⭐',
    commands: ['level', 'quests', 'achievements', 'season', 'leaderboard', 'rewards'],
  },
  shop: { emoji: '🛍️', commands: ['shop', 'business', 'property', 'pet', 'auction', 'trade'] },
  crime: { emoji: '🦹', commands: ['crime', 'rob', 'heist'] },
  settings: { emoji: '⚙️', commands: ['profile', 'settings', 'server', 'referral', 'botinfo'] },
});

function topicSelect(ctx, active) {
  return select({
    id: ctx.id('topic'),
    placeholder: ctx.t('help:choose'),
    options: Object.entries(HELP_TOPICS).map(([key, topic]) => ({
      label: ctx.t(`help:topics.${key}.title`),
      description: ctx.t(`help:topics.${key}.short`),
      value: key,
      emoji: topic.emoji,
      default: key === active,
    })),
  });
}

function links(ctx) {
  const row = [];
  if (ctx.brand.supportInvite)
    row.push(button({ url: ctx.brand.supportInvite, label: ctx.t('common:support_server'), emoji: '🎫' }));
  if (ctx.brand.webUrl)
    row.push(button({ url: ctx.brand.webUrl, label: ctx.t('common:dashboard'), emoji: '🌐' }));
  return row;
}

export function helpHome(ctx) {
  const { t } = ctx;
  return view(
    card({
      accent: 'brand',
      icon: '📖',
      title: t('help:title', { bot: ctx.brand.botName }),
      subtitle: t('help:subtitle', { currency: ctx.brand.currencyName }),
      body: [
        t('help:intro', { currency: ctx.brand.currencyName }),
        '---',
        `**${t('help:quickstart')}**\n${['start', 'daily', 'work', 'bank', 'economy'].map((name) => mention(name)).join(' · ')}`,
        `-# ${t('help:tip')}`,
      ],
      rows: [[topicSelect(ctx)], links(ctx)],
      footer: economyFooter(ctx),
    }),
  );
}

export function helpTopic(ctx, key) {
  const { t } = ctx;
  const topic = HELP_TOPICS[key];
  if (!topic) return helpHome(ctx);
  const commands = topic.commands
    .map((name) => `${mention(name)} — ${t(`commands:${name}.description`)}`)
    .join('\n');
  return view(
    card({
      accent: 'brand',
      icon: topic.emoji,
      title: t(`help:topics.${key}.title`),
      body: [t(`help:topics.${key}.body`, { currency: ctx.brand.currencyName }), '---', commands],
      rows: [
        [topicSelect(ctx, key)],
        [button({ id: ctx.id('home'), label: t('common:back'), emoji: '↩️' }), ...links(ctx)],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

export default defineCommand({
  name: 'help',
  module: 'general',
  guards: { economy: false },
  options: [o.string('topic', { choices: Object.keys(HELP_TOPICS) })],
  async run(ctx) {
    const topic = ctx.str('topic');
    return ctx.reply(topic ? helpTopic(ctx, topic) : helpHome(ctx));
  },
  components: {
    async topic(ctx) {
      return ctx.update(helpTopic(ctx, ctx.values[0]));
    },
    async home(ctx) {
      return ctx.update(helpHome(ctx));
    },
  },
});
