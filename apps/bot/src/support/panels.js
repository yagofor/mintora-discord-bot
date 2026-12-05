import { readFileSync } from 'node:fs';
import { brand } from '@mintora/config';
import { LANGUAGE_LOUNGES, SUPPORT_ROLES, TICKET_CATEGORIES } from '@mintora/core/content/support.js';
import { supportChannel, supportLocale } from '@mintora/core/support/config.js';
import { BRAND_BANNER, button, card, select, translateSelect, view } from '@mintora/discord-ui';
import { LOCALE_META, SUPPORTED_LOCALES } from '@mintora/i18n';
import { AttachmentBuilder } from 'discord.js';
import { mention } from '../lib/mentions.js';

/**
 * Persistent support-server panels. The public copy is rendered in the
 * server's primary language and carries a "read in another language" menu
 * that answers with the same panel, privately, in any supported language.
 * Every button answers privately in the member's own language.
 */

let bannerData;
const banner = () => {
  try {
    bannerData ??= readFileSync(BRAND_BANNER);
    return new AttachmentBuilder(bannerData, { name: 'mintora-banner.png' });
  } catch {
    return null;
  }
};

const RULES = ['respect', 'no_spam', 'no_ads', 'no_trading', 'languages', 'staff'];
const NUMBERS = ['01', '02', '03', '04', '05', '06', '07', '08', '09'];

/** Wraps a panel card: public copy with the translate menu, or a private translation. */
function panel(t, name, content, { ephemeral = false, files = [] } = {}) {
  const translate = [translateSelect(t, name)];
  return view(card({ ...content, rows: [...(content.rows ?? []), translate] }), {
    ephemeral,
    files: ephemeral ? [] : files,
  });
}

const channelLink = (key, fallback) => (supportChannel(key) ? `<#${supportChannel(key)}>` : fallback);

export function rulesPanel({ t, ephemeral = false }) {
  const { botName } = brand();
  const image = ephemeral ? null : banner();
  const lounges = LANGUAGE_LOUNGES.map((lounge) => channelLink(lounge.key, null)).filter(Boolean);
  return panel(
    t,
    'rules',
    {
      accent: 'brand',
      icon: '📜',
      title: t('support:panels.rules.title', { bot: botName }),
      subtitle: t('support:panels.rules.subtitle', { count: SUPPORTED_LOCALES.length }),
      body: [
        image ? { gallery: [{ url: 'attachment://mintora-banner.png', description: botName }] } : null,
        t('support:panels.rules.intro', { bot: botName }),
        '---',
        RULES.map(
          (rule, index) =>
            `\`${NUMBERS[index]}\` ${t(`support:panels.rules.items.${rule}`, { language: LOCALE_META[supportLocale()]?.native ?? 'English' })}`,
        ).join('\n'),
        '---',
        `🌍 ${t('support:panels.rules.global', { lounges: lounges.length ? lounges.join(' ') : '—' })}`,
        `-# ${t('support:panels.rules.verify_hint')}`,
      ],
      rows: [
        [
          button({
            id: 'support:verify:0',
            label: t('support:panels.rules.verify'),
            emoji: '✅',
            style: 'success',
          }),
        ],
      ],
    },
    { ephemeral, files: image ? [image] : [] },
  );
}

export function rolesPanel({ t, ephemeral = false }) {
  const options = (group) =>
    SUPPORT_ROLES.filter((role) => role.selfAssign === group).map((role) => ({
      label: t(`support:template.roles.${role.key}`),
      description: t(`support:panels.roles.descriptions.${role.key}`),
      value: role.key,
      emoji: role.emoji,
    }));
  const pings = options('ping');
  const languages = options('language');
  return panel(
    t,
    'roles',
    {
      accent: 'support',
      icon: '🎭',
      title: t('support:panels.roles.title'),
      subtitle: t('support:panels.roles.subtitle'),
      body: [`🔔 ${t('support:panels.roles.pings_hint')}`, `🌍 ${t('support:panels.roles.languages_hint')}`],
      rows: [
        [
          select({
            id: 'support:pings:0',
            placeholder: t('support:panels.roles.pings'),
            options: pings,
            min: 0,
            max: pings.length,
          }),
        ],
        [
          select({
            id: 'support:langs:0',
            placeholder: t('support:panels.roles.languages'),
            options: languages,
            min: 0,
            max: languages.length,
          }),
        ],
      ],
    },
    { ephemeral },
  );
}

export function ticketPanel({ t, ephemeral = false }) {
  return panel(
    t,
    'tickets',
    {
      accent: 'support',
      icon: '🎫',
      title: t('support:panels.tickets.title'),
      subtitle: t('support:panels.tickets.subtitle'),
      body: [
        t('support:panels.tickets.body'),
        TICKET_CATEGORIES.map(
          (category) =>
            `${category.emoji} **${t(`support:tickets.categories.${category.key}`)}** — ${t(`support:tickets.descriptions.${category.key}`)}`,
        ).join('\n'),
        `-# 🌍 ${t('support:panels.tickets.languages')}`,
      ],
      rows: [
        [
          select({
            id: 'support:ticket:0',
            placeholder: t('support:panels.tickets.choose'),
            options: TICKET_CATEGORIES.map((category) => ({
              label: t(`support:tickets.categories.${category.key}`),
              description: t(`support:tickets.descriptions.${category.key}`),
              value: category.key,
              emoji: category.emoji,
            })),
          }),
        ],
      ],
    },
    { ephemeral },
  );
}

const GUIDE = [
  ['start', '🚀', ['start', 'help', 'daily', 'balance', 'profile']],
  ['earn', '💼', ['work', 'job', 'market', 'craft', 'contracts', 'explore']],
  ['money', '🏦', ['bank', 'pay', 'loan', 'stocks', 'gold', 'economy']],
  ['play', '🎰', ['casino', 'lottery', 'scratch', 'crime', 'heist']],
  ['grow', '🏆', ['level', 'quests', 'achievements', 'season', 'leaderboard']],
  ['own', '🏠', ['shop', 'inventory', 'pet', 'property', 'business', 'auction', 'trade']],
];

export function guidePanel({ t, ephemeral = false }) {
  return panel(
    t,
    'guide',
    {
      accent: 'support',
      icon: '🧭',
      title: t('support:panels.guide.title', { bot: brand().botName }),
      subtitle: t('support:panels.guide.subtitle'),
      body: [
        ...GUIDE.map(
          ([section, icon, commands]) =>
            `${icon} **${t(`support:panels.guide.sections.${section}`)}**\n${commands.map((name) => mention(name)).join(' · ')}`,
        ),
        `-# ${t('support:panels.guide.hint')}`,
      ],
    },
    { ephemeral },
  );
}

/** Panel renderers by name, used by the translate menu. */
export const PANELS = Object.freeze({
  rules: rulesPanel,
  roles: rolesPanel,
  tickets: ticketPanel,
  guide: guidePanel,
});
