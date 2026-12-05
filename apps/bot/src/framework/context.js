import { brand } from '@mintora/config';
import { cid, formatter } from '@mintora/discord-ui';
import { translator } from '@mintora/i18n';
import { MessageFlags } from 'discord.js';

const stripEphemeral = (payload) => ({
  ...payload,
  flags: (payload.flags ?? 0) & ~MessageFlags.Ephemeral,
  ...(payload.files?.length ? {} : { attachments: [] }),
});

/**
 * Per-interaction context handed to every command / component handler.
 */
export class Context {
  /**
   * @param {import('discord.js').Interaction} interaction
   * @param {{ user: any, locale: string, guildConfig: any, module: any, parsed?: any }} data
   */
  constructor(interaction, { user, locale, guildConfig, module, parsed }) {
    this.interaction = interaction;
    this.client = interaction.client;
    this.user = user;
    this.locale = locale;
    this.t = translator(locale);
    this.f = formatter(locale);
    this.guildConfig = guildConfig;
    this.module = module;
    this.parsed = parsed ?? null;
    this.startedAt = Date.now();
    this.brand = brand();
    this.notices = [];
  }

  get userId() {
    return this.interaction.user.id;
  }

  get discordUser() {
    return this.interaction.user;
  }

  get guildId() {
    return this.interaction.guildId ?? null;
  }

  get guild() {
    return this.interaction.guild ?? null;
  }

  get args() {
    return this.parsed?.args ?? [];
  }

  get action() {
    return this.parsed?.action ?? null;
  }

  get isComponent() {
    return this.interaction.isMessageComponent?.() ?? false;
  }

  get isModal() {
    return this.interaction.isModalSubmit?.() ?? false;
  }

  get avatarUrl() {
    return this.interaction.user.displayAvatarURL({ size: 256, extension: 'png' });
  }

  /* ── options ── */
  sub() {
    return this.interaction.options?.getSubcommand?.(false) ?? null;
  }
  group() {
    return this.interaction.options?.getSubcommandGroup?.(false) ?? null;
  }
  str(name, required = false) {
    return this.interaction.options?.getString(name, required) ?? null;
  }
  int(name, required = false) {
    return this.interaction.options?.getInteger(name, required) ?? null;
  }
  num(name, required = false) {
    return this.interaction.options?.getNumber(name, required) ?? null;
  }
  bool(name, required = false) {
    return this.interaction.options?.getBoolean(name, required) ?? null;
  }
  userOption(name, required = false) {
    return this.interaction.options?.getUser(name, required) ?? null;
  }
  channelOption(name, required = false) {
    return this.interaction.options?.getChannel(name, required) ?? null;
  }
  focused() {
    return this.interaction.options?.getFocused?.(true) ?? null;
  }
  /** Values of a select menu interaction. */
  get values() {
    return this.interaction.values ?? [];
  }
  /** Modal text field. */
  field(id) {
    try {
      return this.interaction.fields.getTextInputValue(id);
    } catch {
      return null;
    }
  }
  fieldSelect(id) {
    try {
      return this.interaction.fields.getStringSelectValues(id);
    } catch {
      return [];
    }
  }
  fieldRadio(id) {
    try {
      return this.interaction.fields.getRadioGroup(id, false);
    } catch {
      return null;
    }
  }

  /* ── custom ids ── */
  /** Custom id owned by the current user for this module's prefix. */
  id(action, ...args) {
    return cid(this.module.prefix, action, this.userId, ...args);
  }
  /** Custom id anyone may press. */
  publicId(action, ...args) {
    return cid(this.module.prefix, action, '0', ...args);
  }

  /* ── responses ── */
  get responded() {
    return this.interaction.deferred || this.interaction.replied;
  }

  async defer({ ephemeral = false } = {}) {
    if (this.responded) return;
    if (this.isComponent) return this.interaction.deferUpdate();
    if (this.isModal && this.interaction.isFromMessage?.()) return this.interaction.deferUpdate();
    return this.interaction.deferReply(ephemeral ? { flags: MessageFlags.Ephemeral } : {});
  }

  /** Main response: replies to commands, updates the message for components. */
  async respond(payload) {
    if (this.isComponent || (this.isModal && this.interaction.isFromMessage?.())) return this.update(payload);
    return this.reply(payload);
  }

  /** New message (ephemeral if the payload says so). */
  async reply(payload) {
    const interaction = this.interaction;
    if (interaction.deferred && !interaction.replied && !this.isComponent && !this._updated) {
      return interaction.editReply(stripEphemeral(payload));
    }
    if (this.responded) return interaction.followUp(payload);
    return interaction.reply(payload);
  }

  /** Edits the message the component belongs to. */
  async update(payload) {
    const interaction = this.interaction;
    this._updated = true;
    if (interaction.deferred || interaction.replied) return interaction.editReply(stripEphemeral(payload));
    return interaction.update(stripEphemeral(payload));
  }

  async followUp(payload) {
    return this.interaction.followUp(payload);
  }

  async showModal(modal) {
    this.modalShown = true;
    return this.interaction.showModal(modal);
  }

  /** Queue a small notice (level up, quest complete…) appended after the main response. */
  notice(text) {
    if (text) this.notices.push(text);
  }
}
