import { BUSINESSES } from '@mintora/core/content/businesses.js';
import { COMPANIES } from '@mintora/core/content/companies.js';
import { JOBS } from '@mintora/core/content/jobs.js';
import { PETS } from '@mintora/core/content/pets.js';
import { PROPERTIES } from '@mintora/core/content/properties.js';
import { RECIPES } from '@mintora/core/content/recipes.js';
import { allItems } from '@mintora/core/items/index.js';
import { flattenKeys, loadResources, SUPPORTED_LOCALES, translator } from '@mintora/i18n';
import { distance, fold, tokens } from './text.js';

/**
 * The assistant's knowledge: one document per command, help topic, item,
 * job, business, property, pet, company and casino game, indexed with the
 * words of all seven languages so a question in any of them finds it. Built
 * once (lazily) from code content + translations — no external service.
 *
 * A document: { id, kind, ref, names: Set<token>, words: Set<token> }.
 * Names weigh more than descriptions.
 */

const LOCALES = SUPPORTED_LOCALES.map((locale) => translator(locale));

function texts(key, vars) {
  const values = [];
  for (const t of LOCALES) {
    const value = t(key, vars);
    if (value && value !== key && typeof value === 'string') values.push(value);
  }
  return values;
}

/** Concept words that are not in any translation but people type. */
const SYNONYMS = {
  'topic:money':
    'inflation enflasyon tufe cpi supply arz hazine treasury faiz interest rate merkez bankasi central bank para basma printing deflation',
  'topic:bank': 'bank banka mevduat deposit faiz interest kredi loan borc withdraw cek yatir',
  'topic:casino': 'kumar gamble gambling bahis bet',
  'topic:crime': 'soygun rob robbery hapis jail',
  'topic:work': 'is meslek job kariyer career maas salary energy enerji',
  'topic:market': 'pazar satmak sell sat',
  'topic:invest': 'borsa hisse stock stocks altin gold yatirim',
  'topic:progress': 'seviye level xp gorev quest sezon season',
  'cmd:daily': 'gunluk odul reward streak seri',
  'live:economy':
    'enflasyon inflation tufe cpi faiz rate hazine treasury arz supply ekonomi economy durum status phase evre',
};

function makeDoc(id, kind, ref, names, words = []) {
  const doc = { id, kind, ref, names: new Set(), words: new Set() };
  for (const text of names) for (const token of tokens(text)) doc.names.add(token);
  for (const text of [...words, SYNONYMS[id] ?? '']) for (const token of tokens(text)) doc.words.add(token);
  for (const token of doc.names) doc.words.delete(token);
  return doc;
}

function buildDocs(commands) {
  const docs = [];

  for (const command of commands.values()) {
    if (
      command.scope === 'support' ||
      command.defaultMemberPermissions ||
      (command.type && command.type !== 1)
    )
      continue;
    const base = `commands:${command.name}`;
    const subs = (command.options ?? []).filter((option) => option.type === 1 || option.type === 2);
    docs.push(
      makeDoc(
        `cmd:${command.name}`,
        'command',
        command.name,
        [command.name, ...texts(`${base}.name`)],
        [
          ...texts(`${base}.description`),
          ...subs.flatMap((sub) => [
            sub.name,
            ...texts(`${base}.sub.${sub.name}.name`),
            ...texts(`${base}.sub.${sub.name}.description`),
          ]),
        ],
      ),
    );
  }

  const topics = Object.keys(translator('en').raw('help:topics') ?? {});
  for (const topic of topics)
    docs.push(
      makeDoc(
        `topic:${topic}`,
        'topic',
        topic,
        texts(`help:topics.${topic}.title`, { bot: 'Mintora', currency: '' }),
        [
          ...texts(`help:topics.${topic}.short`, { bot: 'Mintora', currency: '' }),
          ...texts(`help:topics.${topic}.body`, { bot: 'Mintora', currency: '' }),
        ],
      ),
    );

  for (const item of allItems()) {
    if (item.enabled === false) continue;
    const names = [
      item.key.replace(/_/g, ' '),
      ...texts(`items:${item.key}.name`),
      ...Object.values(item.names ?? {}),
    ];
    docs.push(makeDoc(`item:${item.key}`, 'item', item.key, names, texts(`items:${item.key}.desc`)));
  }

  for (const job of JOBS)
    docs.push(
      makeDoc(
        `job:${job.key}`,
        'job',
        job.key,
        [job.key, ...texts(`work:jobs.${job.key}.name`)],
        [
          ...texts(`work:jobs.${job.key}.short`),
          ...texts(`work:jobs.${job.key}.desc`),
          'job meslek is career',
        ],
      ),
    );

  for (const business of BUSINESSES)
    docs.push(
      makeDoc(
        `business:${business.key}`,
        'business',
        business.key,
        [business.key.replace(/_/g, ' '), ...texts(`assets:business.names.${business.key}`)],
        ['business isletme sirket'],
      ),
    );

  for (const property of PROPERTIES)
    docs.push(
      makeDoc(
        `property:${property.key}`,
        'property',
        property.key,
        [property.key.replace(/_/g, ' '), ...texts(`assets:property.names.${property.key}`)],
        ['property emlak ev house mulk rent kira'],
      ),
    );

  for (const pet of PETS)
    docs.push(
      makeDoc(
        `pet:${pet.key}`,
        'pet',
        pet.key,
        [pet.key, ...texts(`assets:pets.species.${pet.key}`)],
        ['pet evcil hayvan'],
      ),
    );

  for (const company of COMPANIES)
    docs.push(
      makeDoc(
        `company:${company.ticker}`,
        'company',
        company.ticker,
        [company.ticker, company.name],
        [company.sector, 'stock hisse share borsa'],
      ),
    );

  for (const game of Object.keys(translator('en').raw('casino:games') ?? {}))
    docs.push(
      makeDoc(
        `game:${game}`,
        'game',
        game,
        [game, ...texts(`casino:games.${game}`)],
        [...texts(`casino:lobby.desc.${game}`), 'casino kumar game oyun'],
      ),
    );

  docs.push(makeDoc('live:economy', 'live', 'economy', [], []));
  return docs;
}

/** Recipes that produce an item (for "how do I get X?"). */
export const recipesFor = (itemKey) => RECIPES.filter((recipe) => recipe.output === itemKey);
/** Recipes that use an item. */
export const recipesUsing = (itemKey) =>
  RECIPES.filter((recipe) => recipe.inputs.some((input) => input.item === itemKey));

let index = null;

const KIND_WEIGHT = { command: 0.9, topic: 1.05, live: 1.15 };

/** Words of each language (from its translation files), for guessing the question's language. */
function localeVocabulary() {
  const resources = loadResources();
  const vocab = new Map();
  for (const locale of SUPPORTED_LOCALES) {
    const words = new Set();
    const t = translator(locale);
    for (const [namespace, tree] of Object.entries(resources[locale] ?? {})) {
      if (namespace === 'panel') continue;
      for (const key of flattenKeys(tree)) {
        const value = t.raw(`${namespace}:${key}`);
        if (typeof value === 'string') for (const token of tokens(value)) words.add(token);
      }
    }
    vocab.set(locale, words);
  }
  // words shared by every language (numbers, brand names) say nothing
  const counts = new Map();
  for (const words of vocab.values()) for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  return { vocab, counts };
}

/** Language whose vocabulary covers the question best (null when unclear). */
export function vocabularyLocale(question) {
  if (!index?.languages) return null;
  const { vocab, counts } = index.languages;
  const query = tokens(question);
  let best = null;
  let bestScore = 0;
  let second = 0;
  for (const [locale, words] of vocab) {
    let score = 0;
    for (const token of query) {
      const shared = counts.get(token);
      if (words.has(token)) score += 1 / shared;
      else if (token.length >= 5)
        for (const word of words)
          if (word.length >= 4 && token.startsWith(word.slice(0, Math.max(4, word.length - 2)))) {
            score += 0.4 / (counts.get(word) ?? 1);
            break;
          }
    }
    if (score > bestScore) {
      second = bestScore;
      bestScore = score;
      best = locale;
    } else if (score > second) second = score;
  }
  return bestScore > 0 && bestScore > second * 1.2 ? best : null;
}

export function buildIndex(commands) {
  const docs = buildDocs(commands);
  const df = new Map();
  for (const doc of docs)
    for (const token of new Set([...doc.names, ...doc.words])) df.set(token, (df.get(token) ?? 0) + 1);
  const vocabulary = [...df.keys()];
  index = { docs, df, vocabulary, total: docs.length, languages: localeVocabulary() };
  return index;
}

export const getIndex = () => index;

/** How well a query token matches a document token: exact 1, prefix 0.75, typo 0.55. */
function closeness(query, term) {
  if (query === term) return 1;
  const shorter = Math.min(query.length, term.length);
  if (shorter >= 3 && (term.startsWith(query) || query.startsWith(term))) return shorter >= 4 ? 0.8 : 0.6;
  if (query.length >= 5 && term.length >= 5 && distance(query, term, 1) <= 1) return 0.55;
  return 0;
}

/**
 * Ranks documents for a question. Returns [{ doc, score }] best first.
 */
export function search(question, { limit = 6 } = {}) {
  if (!index) return [];
  const query = [...new Set(tokens(question))].slice(0, 12);
  if (!query.length) return [];
  const idf = (token) => Math.log(1 + index.total / (index.df.get(token) ?? 1));
  // per query token: vocabulary term → weighted closeness (computed once, not per document)
  const matches = query.map((token) => {
    const map = new Map();
    for (const term of index.vocabulary) {
      const value = closeness(token, term);
      if (value) map.set(term, value * idf(term));
    }
    return map;
  });
  const results = [];
  for (const doc of index.docs) {
    let score = 0;
    let matched = 0;
    for (const map of matches) {
      if (!map.size) continue;
      let best = 0;
      for (const term of doc.names) best = Math.max(best, (map.get(term) ?? 0) * 3);
      for (const term of doc.words) best = Math.max(best, map.get(term) ?? 0);
      if (best > 0) matched++;
      score += best;
    }
    if (!score) continue;
    // reward documents that cover more of the question, and full-name hits
    score *= 0.5 + 0.5 * (matched / query.length);
    if (doc.names.size && [...doc.names].every((name) => query.includes(name))) score *= 1.3;
    // on ties prefer the thing asked about over the command that manages it, and live data over prose
    score *= KIND_WEIGHT[doc.kind] ?? 1;
    results.push({ doc, score });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

export { fold };
