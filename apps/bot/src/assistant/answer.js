import { brand } from '@mintora/config';
import { monetary } from '@mintora/core';
import { BUSINESS_MAP } from '@mintora/core/content/businesses.js';
import { COMPANIES } from '@mintora/core/content/companies.js';
import { JOBS } from '@mintora/core/content/jobs.js';
import { PET_MAP } from '@mintora/core/content/pets.js';
import { PROPERTIES } from '@mintora/core/content/properties.js';
import { getItem, itemName } from '@mintora/core/items/index.js';
import { isSellable, marketQuote } from '@mintora/core/market/index.js';
import { economyReport } from '@mintora/core/monetary/report.js';
import { getCompany } from '@mintora/core/stocks/trading.js';
import { card, cid, select } from '@mintora/discord-ui';
import { GAME_ICONS } from '../commands/casino/views.js';
import { mention } from '../lib/mentions.js';
import { getIndex, recipesFor, recipesUsing } from './knowledge.js';

/**
 * Turns a knowledge document into an answer card in the asker's language,
 * with live numbers (market prices, share prices, the economy) where they
 * exist. Every renderer returns { icon, title, body: [...] }.
 */

const KIND_ICON = {
  command: '⌨️',
  topic: '📖',
  job: '💼',
  business: '🏪',
  property: '🏠',
  pet: '🐾',
  company: '💹',
  game: '🎰',
  live: '🏛️',
};

const field = (label, value) =>
  value === null || value === undefined || value === '' ? null : [label, value];
const fields = (pairs) => ({ fields: pairs.filter(Boolean), inline: true });

function commandAnswer({ t }, name, commands) {
  const command = commands.get(name);
  const base = `commands:${name}`;
  const subs = (command?.options ?? []).filter((option) => option.type === 1);
  const groups = (command?.options ?? []).filter((option) => option.type === 2);
  const lines = [
    ...subs.map((sub) => `${mention(name, sub.name)} — ${t(`${base}.sub.${sub.name}.description`)}`),
    ...groups.flatMap((group) =>
      (group.options ?? []).map(
        (sub) =>
          `${mention(name, group.name, sub.name)} — ${t(`${base}.group.${group.name}.sub.${sub.name}.description`)}`,
      ),
    ),
  ];
  return {
    icon: KIND_ICON.command,
    title: `/${t(`${base}.name`) === `${base}.name` ? name : t(`${base}.name`)}`,
    body: [
      `${mention(name)} — ${t(`${base}.description`)}`,
      lines.length ? `**${t('assistant:labels.subcommands')}**\n${lines.slice(0, 12).join('\n')}` : null,
    ],
  };
}

function topicAnswer({ t }, topic) {
  const vars = { bot: brand().botName, currency: brand().currencyEmoji };
  return {
    icon: KIND_ICON.topic,
    title: t(`help:topics.${topic}.title`, vars),
    body: [`-# ${t(`help:topics.${topic}.short`, vars)}`, t(`help:topics.${topic}.body`, vars)],
  };
}

async function itemAnswer({ t, f }, key) {
  const item = getItem(key);
  if (!item) return null;
  const desc = item.descriptions?.[t.locale] ?? t(`items:${item.key}.desc`);
  const sellable = isSellable(item);
  const quote = sellable ? await marketQuote(item.key, 1, 'sell').catch(() => null) : null;
  const ways = [];
  if (item.inShop && item.basePrice) ways.push(`🛍️ ${t('assistant:sources.shop', { cmd: mention('shop') })}`);
  for (const recipe of recipesFor(item.key).slice(0, 2)) {
    const inputs = recipe.inputs
      .map((input) => {
        const part = getItem(input.item);
        return part ? `${input.qty}× ${part.emoji} ${itemName(part, t)}` : null;
      })
      .filter(Boolean)
      .join(', ');
    ways.push(`🛠️ ${t('assistant:sources.craft', { cmd: mention('craft'), inputs })}`);
  }
  if (item.category === 'resource')
    ways.push(`⛏️ ${t('assistant:sources.gather', { work: mention('work'), explore: mention('explore') })}`);
  if (sellable) ways.push(`🏪 ${t('assistant:sources.market', { cmd: mention('market') })}`);
  if (!ways.length) ways.push(`📦 ${t('assistant:sources.crate')}`);
  const uses = recipesUsing(item.key)
    .map((recipe) => getItem(recipe.output))
    .filter(Boolean)
    .filter((value, index, list) => list.findIndex((other) => other.key === value.key) === index)
    .slice(0, 6)
    .map((output) => `${output.emoji} ${itemName(output, t)}`);
  return {
    icon: item.emoji,
    title: itemName(item, t),
    body: [
      desc && desc !== `items:${item.key}.desc` ? desc : null,
      fields([
        field(`✨ ${t('assistant:labels.rarity')}`, t(`common:rarity.${item.rarity}`)),
        item.inShop && item.basePrice
          ? field(`🛍️ ${t('assistant:labels.shop_price')}`, f.money(monetary.price(item.basePrice)))
          : null,
        quote
          ? field(
              `🏪 ${t('assistant:labels.market_price')}`,
              f.money(BigInt(Math.max(1, Math.round(quote.unit)))),
            )
          : null,
        item.levelReq > 1 ? field(`⭐ ${t('assistant:labels.level')}`, f.num(item.levelReq)) : null,
      ]),
      `**${t('assistant:labels.how_to_get')}**\n${ways.join('\n')}`,
      uses.length ? `**${t('assistant:labels.used_in')}**\n${uses.join(' · ')}` : null,
    ],
  };
}

function jobAnswer({ t, f }, key) {
  const job = JOBS.find((entry) => entry.key === key);
  if (!job) return null;
  return {
    icon: job.emoji,
    title: t(`work:jobs.${key}.name`),
    body: [
      t(`work:jobs.${key}.desc`),
      fields([
        field(`⭐ ${t('assistant:labels.level')}`, f.num(job.level)),
        field(`⚡ ${t('assistant:labels.energy')}`, f.num(job.energy)),
        field(
          `🏷️ ${t('assistant:labels.type')}`,
          t(`assistant:job_types.${job.type === 'production' ? 'production' : 'service'}`),
        ),
        job.pay ? field(`💵 ${t('assistant:labels.pay')}`, f.money(monetary.wage(job.pay))) : null,
      ]),
      `${mention('job')} · ${mention('work')}`,
    ],
  };
}

function businessAnswer({ t, f }, key) {
  const business = BUSINESS_MAP.get(key);
  if (!business) return null;
  return {
    icon: business.emoji,
    title: t(`assets:business.names.${key}`),
    body: [
      fields([
        field(`💰 ${t('assistant:labels.cost')}`, f.money(monetary.price(business.cost))),
        field(
          `📈 ${t('assistant:labels.revenue')}`,
          t('assistant:per_hour', { amount: f.money(monetary.price(business.revenue)) }),
        ),
        field(`📦 ${t('assistant:labels.cap')}`, t('assistant:hours', { count: business.capHours })),
        field(`⭐ ${t('assistant:labels.level')}`, f.num(business.level)),
      ]),
      mention('business'),
    ],
  };
}

function propertyAnswer({ t, f }, key) {
  const property = PROPERTIES.find((entry) => entry.key === key);
  if (!property) return null;
  return {
    icon: property.emoji,
    title: t(`assets:property.names.${key}`),
    body: [
      fields([
        field(`💰 ${t('assistant:labels.cost')}`, f.money(monetary.price(property.price))),
        field(
          `🏦 ${t('assistant:labels.rent')}`,
          t('assistant:per_day', { amount: f.money(monetary.price(property.rentPerDay)) }),
        ),
        field(`🌍 ${t('assistant:labels.limit')}`, f.num(property.limit)),
        field(`⭐ ${t('assistant:labels.level')}`, f.num(property.level)),
      ]),
      mention('property'),
    ],
  };
}

function petAnswer({ t, f }, key) {
  const pet = PET_MAP.get(key);
  if (!pet) return null;
  return {
    icon: pet.emoji,
    title: t(`assets:pets.species.${key}`),
    body: [
      fields([
        field(`🥚 ${t('assistant:labels.egg')}`, t(`common:rarity.${pet.egg}`)),
        field(
          `✨ ${t('assistant:labels.perk')}`,
          t(`assets:pets.perks.${pet.perk}`, { value: f.pct(pet.value, true) }),
        ),
      ]),
      mention('pet'),
    ],
  };
}

async function companyAnswer({ t, f }, ticker) {
  const base = COMPANIES.find((entry) => entry.ticker === ticker);
  const company = (await getCompany(null, ticker).catch(() => null)) ?? base;
  if (!company) return null;
  const change = company.prevClose ? company.price / company.prevClose - 1 : null;
  return {
    icon: base?.emoji ?? KIND_ICON.company,
    title: `${company.name} ($${ticker})`,
    body: [
      fields([
        field(
          `💹 ${t('assistant:labels.price')}`,
          `${f.money(BigInt(Math.round(company.price)))}${change !== null ? ` ${f.delta(change)}` : ''}`,
        ),
        field(`🏭 ${t('assistant:labels.sector')}`, base?.sector ?? company.sector),
        base?.dividendYield
          ? field(`💵 ${t('assistant:labels.dividend')}`, f.pct(base.dividendYield, true))
          : null,
      ]),
      mention('stocks', 'view'),
    ],
  };
}

function gameAnswer({ t }, game) {
  return {
    icon: GAME_ICONS[game] ?? KIND_ICON.game,
    title: t(`casino:games.${game}`),
    body: [
      t(`casino:lobby.desc.${game}`),
      game === 'lottery'
        ? mention('lottery')
        : game === 'scratch'
          ? mention('scratch')
          : mention('casino', game),
      `-# ${mention('fair')}`,
    ],
  };
}

async function economyAnswer({ t, f }) {
  const report = await economyReport({ hours: 24 * 8 }).catch(() => null);
  const state = report?.state ?? monetary.monetarySnapshot();
  return {
    icon: KIND_ICON.live,
    title: t('assistant:economy.title'),
    body: [
      fields([
        field(`🌦️ ${t('assistant:economy.phase')}`, t(`common:phases.${state.phase}`)),
        field(`🛒 ${t('assistant:economy.cpi')}`, f.dec(state.cpi)),
        report?.latest
          ? field(`🎈 ${t('assistant:economy.inflation')}`, f.delta(report.latest.inflation7d ?? 0))
          : null,
        field(`📊 ${t('assistant:economy.rate')}`, `${f.fixed(state.policyRate)}%`),
        field(`🏛️ ${t('assistant:economy.reserve')}`, f.pct(state.reserve ?? 0, true)),
        state.totalSupply
          ? field(`🖨️ ${t('assistant:economy.supply')}`, f.money(state.totalSupply, { compact: 'auto' }))
          : null,
      ]),
      t('assistant:economy.more', { cmd: mention('economy') }),
    ],
  };
}

/** Renders one document; null when it no longer exists. */
export async function renderDoc(i18n, doc, { commands }) {
  switch (doc.kind) {
    case 'command':
      return commandAnswer(i18n, doc.ref, commands);
    case 'topic':
      return topicAnswer(i18n, doc.ref);
    case 'item':
      return itemAnswer(i18n, doc.ref);
    case 'job':
      return jobAnswer(i18n, doc.ref);
    case 'business':
      return businessAnswer(i18n, doc.ref);
    case 'property':
      return propertyAnswer(i18n, doc.ref);
    case 'pet':
      return petAnswer(i18n, doc.ref);
    case 'company':
      return companyAnswer(i18n, doc.ref);
    case 'game':
      return gameAnswer(i18n, doc.ref);
    case 'live':
      return economyAnswer(i18n);
    default:
      return null;
  }
}

/** Short label of a document for the "related answers" menu. */
export function docLabel({ t }, doc) {
  switch (doc.kind) {
    case 'command':
      return { label: `/${doc.ref}`, emoji: KIND_ICON.command };
    case 'topic':
      return { label: t(`help:topics.${doc.ref}.title`), emoji: KIND_ICON.topic };
    case 'item': {
      const item = getItem(doc.ref);
      return { label: itemName(item, t), emoji: item?.emoji };
    }
    case 'job':
      return { label: t(`work:jobs.${doc.ref}.name`), emoji: JOBS.find((job) => job.key === doc.ref)?.emoji };
    case 'business':
      return { label: t(`assets:business.names.${doc.ref}`), emoji: BUSINESS_MAP.get(doc.ref)?.emoji };
    case 'property':
      return {
        label: t(`assets:property.names.${doc.ref}`),
        emoji: PROPERTIES.find((entry) => entry.key === doc.ref)?.emoji,
      };
    case 'pet':
      return { label: t(`assets:pets.species.${doc.ref}`), emoji: PET_MAP.get(doc.ref)?.emoji };
    case 'company':
      return { label: `$${doc.ref}`, emoji: KIND_ICON.company };
    case 'game':
      return { label: t(`casino:games.${doc.ref}`), emoji: GAME_ICONS[doc.ref] ?? KIND_ICON.game };
    default:
      return { label: t('assistant:economy.title'), emoji: KIND_ICON.live };
  }
}

/**
 * The full answer card: best match + a "related answers" menu with the
 * other close matches (the menu re-renders privately for whoever picks it).
 */
export async function answerCard(i18n, { question, results, commands, ephemeral = false }) {
  const { t } = i18n;
  const [best, ...rest] = results;
  const answer = best ? await renderDoc(i18n, best.doc, { commands }) : null;
  if (!answer) {
    return card({
      accent: 'support',
      icon: '🤔',
      title: t('assistant:title'),
      body: [t('assistant:not_found', { help: mention('help') })],
      footer: t('assistant:footer'),
    });
  }
  const related = rest.filter((entry) => entry.score >= best.score * 0.35).slice(0, 5);
  const rows = related.length
    ? [
        [
          select({
            id: cid('assistant', 'pick', '0'),
            placeholder: t('assistant:did_you_mean'),
            options: related.map((entry) => {
              const { label, emoji } = docLabel(i18n, entry.doc);
              return { label: String(label ?? entry.doc.ref).slice(0, 100), value: entry.doc.id, emoji };
            }),
          }),
        ],
      ]
    : [];
  return card({
    accent: 'support',
    icon: answer.icon,
    title: answer.title,
    subtitle: question ? t('assistant:subtitle', { question: question.slice(0, 80) }) : undefined,
    body: answer.body.filter((entry) => entry !== null && entry !== undefined),
    rows,
    footer: ephemeral ? undefined : t('assistant:footer'),
  });
}

/** Document by id (for the related-answers menu). */
export const docById = (id) => getIndex()?.docs.find((doc) => doc.id === id) ?? null;
