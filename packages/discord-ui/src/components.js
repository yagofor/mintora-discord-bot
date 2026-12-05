import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  ContainerBuilder,
  FileBuilder,
  LabelBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  ModalBuilder,
  RadioGroupBuilder,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  ThumbnailBuilder,
  UserSelectMenuBuilder,
} from 'discord.js';
import { truncate } from './format.js';

/** Thin, null-safe factories over discord.js builders (Components V2). */

export const text = (content) => new TextDisplayBuilder().setContent(truncate(content || '​', 4000));

export const separator = (spacing = 'small', divider = true) =>
  new SeparatorBuilder()
    .setDivider(divider)
    .setSpacing(spacing === 'large' ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);

export const spacer = () => separator('small', false);

export function thumbnail(url, description) {
  const builder = new ThumbnailBuilder().setURL(url);
  if (description) builder.setDescription(truncate(description, 1024));
  return builder;
}

/** Section: up to 3 text blocks + a thumbnail or button accessory. */
export function section(texts, accessory) {
  const builder = new SectionBuilder().addTextDisplayComponents(
    ...(Array.isArray(texts) ? texts : [texts]).filter(Boolean).slice(0, 3).map(text),
  );
  if (accessory instanceof ButtonBuilder) builder.setButtonAccessory(accessory);
  else if (accessory instanceof ThumbnailBuilder) builder.setThumbnailAccessory(accessory);
  else if (typeof accessory === 'string') builder.setThumbnailAccessory(thumbnail(accessory));
  return builder;
}

export function gallery(items) {
  return new MediaGalleryBuilder().addItems(
    ...items.slice(0, 10).map((item) => {
      const entry = new MediaGalleryItemBuilder().setURL(typeof item === 'string' ? item : item.url);
      if (item.description) entry.setDescription(truncate(item.description, 1024));
      if (item.spoiler) entry.setSpoiler(true);
      return entry;
    }),
  );
}

export const file = (url, spoiler = false) => new FileBuilder().setURL(url).setSpoiler(spoiler);

const STYLES = {
  primary: ButtonStyle.Primary,
  secondary: ButtonStyle.Secondary,
  success: ButtonStyle.Success,
  danger: ButtonStyle.Danger,
  link: ButtonStyle.Link,
};

/**
 * @param {{ id?: string, url?: string, label?: string, emoji?: string|object, style?: keyof STYLES, disabled?: boolean }} options
 */
export function button({ id, url, label, emoji, style = 'secondary', disabled = false }) {
  const builder = new ButtonBuilder();
  if (url) builder.setStyle(ButtonStyle.Link).setURL(url);
  else builder.setStyle(STYLES[style] ?? ButtonStyle.Secondary).setCustomId(id);
  if (label) builder.setLabel(truncate(label, 80));
  if (emoji) builder.setEmoji(emoji);
  if (!label && !emoji) builder.setLabel('​');
  builder.setDisabled(Boolean(disabled));
  return builder;
}

export const row = (...components) =>
  new ActionRowBuilder().addComponents(...components.flat().filter(Boolean).slice(0, 5));

/**
 * @param {{ id: string, placeholder?: string, options: { label: string, value: string, description?: string, emoji?: any, default?: boolean }[], min?: number, max?: number, disabled?: boolean }} config
 */
export function select({ id, placeholder, options, min = 1, max = 1, disabled = false }) {
  const builder = new StringSelectMenuBuilder()
    .setCustomId(id)
    .setMinValues(min)
    .setMaxValues(Math.min(max, options.length || 1))
    .setDisabled(disabled);
  if (placeholder) builder.setPlaceholder(truncate(placeholder, 150));
  builder.addOptions(
    options.slice(0, 25).map((option) => {
      const entry = new StringSelectMenuOptionBuilder()
        .setLabel(truncate(option.label, 100))
        .setValue(String(option.value).slice(0, 100));
      if (option.description) entry.setDescription(truncate(option.description, 100));
      if (option.emoji) entry.setEmoji(option.emoji);
      if (option.default) entry.setDefault(true);
      return entry;
    }),
  );
  return builder;
}

export function userSelect({ id, placeholder, min = 1, max = 1 }) {
  const builder = new UserSelectMenuBuilder().setCustomId(id).setMinValues(min).setMaxValues(max);
  if (placeholder) builder.setPlaceholder(truncate(placeholder, 150));
  return builder;
}

export function channelSelect({
  id,
  placeholder,
  types = [ChannelType.GuildText, ChannelType.GuildAnnouncement],
  defaults = [],
}) {
  const builder = new ChannelSelectMenuBuilder()
    .setCustomId(id)
    .setChannelTypes(...types)
    .setMinValues(0)
    .setMaxValues(1);
  if (placeholder) builder.setPlaceholder(truncate(placeholder, 150));
  if (defaults.length) builder.setDefaultChannels(...defaults);
  return builder;
}

/** Container (the Components V2 replacement for embeds). */
export function container(accentColor, ...children) {
  const builder = new ContainerBuilder();
  if (accentColor !== undefined && accentColor !== null) builder.setAccentColor(accentColor);
  for (const child of children.flat()) addToContainer(builder, child);
  return builder;
}

export function addToContainer(builder, child) {
  if (!child) return builder;
  if (typeof child === 'string') return builder.addTextDisplayComponents(text(child));
  if (child instanceof TextDisplayBuilder) return builder.addTextDisplayComponents(child);
  if (child instanceof SeparatorBuilder) return builder.addSeparatorComponents(child);
  if (child instanceof SectionBuilder) return builder.addSectionComponents(child);
  if (child instanceof MediaGalleryBuilder) return builder.addMediaGalleryComponents(child);
  if (child instanceof FileBuilder) return builder.addFileComponents(child);
  if (child instanceof ActionRowBuilder) return builder.addActionRowComponents(child);
  throw new Error(`Unsupported container child: ${child?.constructor?.name}`);
}

/* ───────────────────────────── Modals ───────────────────────────── */

/**
 * @param {{ id: string, title: string, fields: Array<
 *   { type?: 'text', id: string, label: string, description?: string, placeholder?: string, value?: string, style?: 'short'|'paragraph', required?: boolean, min?: number, max?: number } |
 *   { type: 'select', id: string, label: string, description?: string, options: any[], min?: number, max?: number, required?: boolean } |
 *   { type: 'radio', id: string, label: string, description?: string, options: { label: string, value: string, description?: string }[], required?: boolean } |
 *   { type: 'info', content: string }
 * > }} config
 */
export function modal({ id, title, fields }) {
  const builder = new ModalBuilder().setCustomId(id).setTitle(truncate(title, 45));
  for (const field of fields.slice(0, 5)) {
    if (field.type === 'info') {
      builder.addTextDisplayComponents(text(field.content));
      continue;
    }
    const label = new LabelBuilder().setLabel(truncate(field.label, 45));
    if (field.description) label.setDescription(truncate(field.description, 100));
    if (field.type === 'select') {
      const menu = select({ id: field.id, options: field.options, min: field.min ?? 1, max: field.max ?? 1 });
      if (field.required === false) menu.setRequired(false);
      label.setStringSelectMenuComponent(menu);
    } else if (field.type === 'radio') {
      const radio = new RadioGroupBuilder().setCustomId(field.id);
      radio.addOptions(
        field.options.slice(0, 10).map((option) => ({
          label: truncate(option.label, 100),
          value: option.value,
          ...(option.description ? { description: truncate(option.description, 100) } : {}),
          ...(option.default ? { default: true } : {}),
        })),
      );
      if (field.required !== undefined) radio.setRequired(field.required);
      label.setRadioGroupComponent(radio);
    } else {
      const input = new TextInputBuilder()
        .setCustomId(field.id)
        .setStyle(field.style === 'paragraph' ? TextInputStyle.Paragraph : TextInputStyle.Short)
        .setRequired(field.required ?? true);
      if (field.placeholder) input.setPlaceholder(truncate(field.placeholder, 100));
      if (field.value) input.setValue(truncate(field.value, 4000));
      if (field.min !== undefined) input.setMinLength(field.min);
      if (field.max !== undefined) input.setMaxLength(field.max);
      label.setTextInputComponent(input);
    }
    builder.addLabelComponents(label);
  }
  return builder;
}
