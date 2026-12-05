import { getEnv } from '@mintora/config';
import { bans, createLogger, users } from '@mintora/core';
import { card, formatter, view } from '@mintora/discord-ui';
import { normalizeLocale, translator } from '@mintora/i18n';
import { Events } from 'discord.js';
import { answerCard } from './answer.js';
import { buildIndex, getIndex, search, vocabularyLocale } from './knowledge.js';
import { guessLocale } from './text.js';

const log = createLogger('assistant');

/**
 * "Ask the bot": mention it (or reply to it, or DM it) with a question about
 * any system — commands, items, prices, jobs, businesses, stocks, the
 * economy — and it answers from a local index of the game's own content and
 * live data. No AI service, no extra process: a lookup costs a few ms.
 */

const COOLDOWN_MS = 4_000;
const last = new Map();

export const i18nFor = (locale) => ({ t: translator(locale), f: formatter(locale), locale });

export function ensureIndex(commands) {
  return getIndex() ?? buildIndex(commands);
}

async function localeFor(message, question) {
  const guessed =
    guessLocale(question) === 'ru' ? 'ru' : (vocabularyLocale(question) ?? guessLocale(question));
  if (guessed && guessed !== 'en') return guessed;
  const stored = await users.getUser(message.author.id).catch(() => null);
  if (stored?.locale) return normalizeLocale(stored.locale);
  return guessed ?? normalizeLocale(message.guild?.preferredLocale ?? 'en');
}

export function registerAssistant(client, { registry }) {
  if (getEnv().ASSISTANT_ENABLED === false) return;
  client.on(Events.MessageCreate, async (message) => {
    try {
      if (message.author.bot || message.webhookId || !client.user) return;
      const direct = !message.guild;
      if (!direct && !message.mentions.users.has(client.user.id)) return;
      if (message.mentions.everyone) return;
      const question = message.content
        .replace(new RegExp(`<@!?${client.user.id}>`, 'g'), ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 300);
      // a plain reply to one of the bot's messages without a question is not a question
      if (!question && message.reference && !message.content.includes(client.user.id)) return;
      const now = Date.now();
      if (now - (last.get(message.author.id) ?? 0) < COOLDOWN_MS) return;
      last.set(message.author.id, now);
      if (last.size > 5_000) last.clear();
      if (await bans.getActiveBan(message.author.id).catch(() => null)) return;

      const locale = await localeFor(message, question);
      const i18n = i18nFor(locale);
      ensureIndex(registry.commands);
      const payload = question
        ? view(await answerCard(i18n, { question, results: search(question), commands: registry.commands }), {
            mentions: { users: [] },
          })
        : view(
            card({
              accent: 'support',
              icon: '👋',
              title: i18n.t('assistant:title'),
              body: [i18n.t('assistant:empty', { bot: client.user.username })],
              footer: i18n.t('assistant:footer'),
            }),
          );
      await message.reply({ ...payload, allowedMentions: { parse: [], repliedUser: false } });
    } catch (error) {
      log.debug({ err: error }, 'assistant answer failed');
    }
  });
}
