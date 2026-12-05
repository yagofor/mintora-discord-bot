import {
  ActionRowBuilder,
  ButtonBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
} from 'discord.js';
import {
  addToContainer,
  button,
  container,
  gallery,
  row,
  section,
  separator,
  text,
  thumbnail as thumbnailOf,
} from './components.js';
import { applyCustomEmojis, emoji, emojiImageUrl, richText } from './emoji.js';
import { accent as accentOf, COLORS } from './theme.js';

/**
 * The Mintora card standard — every screen is built from it:
 *
 *   ┃ ## Title                              [badge / avatar]
 *   ┃ -# context line
 *   ┃ ─────────────────
 *   ┃ -# HERO LABEL            (optional key figure)
 *   ┃ # Ⓜ 12,345
 *   ┃ body blocks: icon · label · value lines, groups split by dividers
 *   ┃
 *   ┃ [primary action] [secondary] [🔄]
 *   ┃ ─────────────────
 *   ┃ -# Ⓜ footer · context
 *
 * The accent bar uses the module colour (theme.js). When the custom emoji set
 * is uploaded, the header shows the module badge (the custom emoji artwork)
 * instead of an inline icon.
 *
 * @param {{
 *   accent?: number | string,
 *   icon?: string,
 *   title?: string,
 *   subtitle?: string,
 *   thumbnail?: string,
 *   headerButton?: import('discord.js').ButtonBuilder,
 *   badge?: boolean,
 *   compact?: boolean,
 *   hero?: { label?: string, value: string, hint?: string },
 *   body?: Array<any>,
 *   rows?: Array<any[] | ActionRowBuilder>,
 *   footer?: string,
 * }} options
 */
export function card({
  accent = 'brand',
  icon,
  title,
  subtitle,
  thumbnail,
  headerButton,
  badge = true,
  compact = false,
  hero,
  body = [],
  rows = [],
  footer,
}) {
  const color = typeof accent === 'number' ? accent : accentOf(accent);
  const box = container(color);
  const badgeUrl = badge && !compact && icon && !thumbnail && !headerButton ? emojiImageUrl(icon) : null;
  const level = compact ? '###' : '##';
  const heading = (withIcon) =>
    [
      title ? `${level} ${withIcon && icon ? `${icon} ` : ''}${title}` : null,
      subtitle ? `-# ${subtitle}` : null,
    ]
      .filter(Boolean)
      .join('\n');
  if (title || subtitle) {
    if (thumbnail || headerButton) addToContainer(box, section(heading(true), headerButton ?? thumbnail));
    else if (badgeUrl) {
      const header = section(heading(false), thumbnailOf(badgeUrl));
      BADGES.set(header, heading(true));
      addToContainer(box, header);
    } else addToContainer(box, text(heading(true)));
  }
  const blocks = [hero ? heroBlock(hero) : null, ...body].filter(
    (block) => block !== null && block !== undefined && block !== false,
  );
  if ((title || subtitle) && blocks.length && !isSeparator(blocks[0])) addToContainer(box, separator());
  for (const block of blocks) renderBlock(box, block);
  const actionRows = rows
    .filter(Boolean)
    .map((entry) => (entry instanceof ActionRowBuilder ? entry : row(...entry)));
  const nonEmpty = actionRows.filter((entry) => entry.components.length > 0);
  if (nonEmpty.length) {
    if (blocks.length || title || subtitle) addToContainer(box, separator('small', false));
    for (const entry of nonEmpty) addToContainer(box, entry);
  }
  if (footer) {
    addToContainer(box, separator('small', !nonEmpty.length));
    addToContainer(box, text(`-# ${brandFooter(footer)}`));
  }
  return box;
}

/** Header sections that carry a badge, with the plain heading to fall back to. */
const BADGES = new WeakMap();

/** Key figure shown big under the header. */
export function heroBlock({ label, value, hint }) {
  return [label ? `-# ${label}` : null, `# ${value}`, hint ? `-# ${hint}` : null].filter(Boolean).join('\n');
}

const STARTS_WITH_COIN = /^(Ⓜ|<a?:m_mint:\d+>)/u;

/** Footers carry the brand mark (the currency coin) first. */
function brandFooter(footer) {
  const mark = emoji('currency');
  return STARTS_WITH_COIN.test(footer) || footer.startsWith(mark) ? footer : `${mark} ${footer}`;
}

const isSeparator = (block) => block === '---' || block === '===' || block?.separator;

function renderBlock(box, block) {
  if (typeof block === 'string') {
    if (block === '---') return addToContainer(box, separator());
    if (block === '===') return addToContainer(box, separator('large'));
    if (block === '   ') return addToContainer(box, separator('small', false));
    return addToContainer(box, text(block));
  }
  if (block.separator)
    return addToContainer(
      box,
      separator(block.separator === 'large' ? 'large' : 'small', block.divider !== false),
    );
  if (block.fields) return addToContainer(box, text(fields(block.fields, block)));
  if (block.section)
    return addToContainer(box, section(block.section.text, block.section.button ?? block.section.thumbnail));
  if (block.gallery) return addToContainer(box, gallery(block.gallery));
  if (block.row) return addToContainer(box, row(...block.row));
  if (block.text) return addToContainer(box, text(block.text));
  return addToContainer(box, block);
}

/**
 * Renders label/value pairs. `inline` puts two per line separated by a dot.
 * @param {Array<[string, string] | null>} pairs
 */
export function fields(pairs, { inline = false } = {}) {
  const entries = pairs.filter(Boolean).map(([label, value]) => `**${label}**${inline ? ' ' : '\n'}${value}`);
  if (!inline) return entries.join('\n');
  const lines = [];
  for (let i = 0; i < entries.length; i += 2) lines.push(entries.slice(i, i + 2).join('　·　'));
  return lines.join('\n');
}

/** "label · value" one-liners, compact for mobile. */
export const line = (icon, label, value) => `${icon ? `${icon} ` : ''}**${label}** · ${value}`;

/** Status cards (success / error / warning / info). */
export function alert(kind, title, description, { footer, rows } = {}) {
  const icons = {
    success: emoji('success'),
    error: emoji('error'),
    warning: emoji('warning'),
    info: emoji('info'),
  };
  const colors = {
    success: COLORS.success,
    error: COLORS.danger,
    warning: COLORS.warning,
    info: COLORS.info,
  };
  return card({
    accent: colors[kind] ?? COLORS.info,
    icon: icons[kind],
    title,
    compact: true,
    body: description ? [description] : [],
    footer,
    rows,
  });
}

/**
 * Wraps containers into a sendable Components V2 payload. Mentions never ping by default.
 * @param {any | any[]} components
 * @param {{ ephemeral?: boolean, files?: any[], mentions?: object }} [options]
 */
export function view(components, { ephemeral = false, files = [], mentions } = {}) {
  let flags = MessageFlags.IsComponentsV2;
  if (ephemeral) flags |= MessageFlags.Ephemeral;
  const list = Array.isArray(components) ? components : [components];
  if (countComponents(list) > COMPONENT_LIMIT) dropBadges(list);
  return {
    components: applyCustomEmojis(list),
    files,
    flags,
    allowedMentions: mentions ?? { parse: [] },
  };
}

const COMPONENT_LIMIT = 40;

function countComponents(list) {
  let count = 0;
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    count++;
    for (const child of node.components ?? []) walk(child);
    if (node.accessory) walk(node.accessory);
  };
  for (const node of list) walk(node);
  return count;
}

/** Badges are decoration: drop them (back to an inline icon) when a message is full. */
function dropBadges(list) {
  for (const node of list) {
    if (!Array.isArray(node?.components)) continue;
    node.components = node.components.map((child) =>
      BADGES.has(child) ? text(richText(BADGES.get(child))) : child,
    );
  }
}

/* ───────────────────────────── Navigation helpers ───────────────────────────── */

/**
 * Pagination row: ⏮ ◀ [3/9] ▶ ⏭. `makeId(page)` returns the custom id for a page.
 */
export function paginationRow({ page, pages, makeId, extra = [] }) {
  const last = Math.max(1, pages);
  return row(
    button({ id: makeId(1, 'f'), emoji: emoji('first'), disabled: page <= 1 }),
    button({ id: makeId(Math.max(1, page - 1), 'p'), emoji: emoji('arrowLeft'), disabled: page <= 1 }),
    button({ id: makeId(page, 'c'), label: `${page} / ${last}`, disabled: true }),
    button({ id: makeId(Math.min(last, page + 1), 'n'), emoji: emoji('arrowRight'), disabled: page >= last }),
    button({ id: makeId(last, 'l'), emoji: emoji('last'), disabled: page >= last }),
    ...extra,
  );
}

/** Tab row where the active tab is highlighted. */
export function tabsRow(tabs, active, makeId) {
  return row(
    ...tabs.slice(0, 5).map((tab) =>
      button({
        id: makeId(tab.key),
        label: tab.label,
        emoji: tab.emoji,
        style: tab.key === active ? 'primary' : 'secondary',
        disabled: tab.key === active,
      }),
    ),
  );
}

export const isComponent = (value) =>
  value instanceof ButtonBuilder ||
  value instanceof StringSelectMenuBuilder ||
  value instanceof UserSelectMenuBuilder;
