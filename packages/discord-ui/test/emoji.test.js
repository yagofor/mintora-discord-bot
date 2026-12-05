import { afterEach, describe, expect, it } from 'vitest';
import { EMOJI_MANIFEST } from '../src/emoji-manifest.js';
import {
  button,
  card,
  componentEmoji,
  customEmoji,
  inspectPayload,
  richText,
  row,
  select,
  setCustomEmojis,
  view,
} from '../src/index.js';

/** Pretend every emoji of the set was uploaded (fake snowflakes). */
function uploadAll() {
  const ids = {};
  let next = 100000000000000000n;
  for (const name of Object.keys(EMOJI_MANIFEST.emojis)) ids[name] = String(next++);
  setCustomEmojis(ids);
  return ids;
}

describe('custom emoji set', () => {
  afterEach(() => setCustomEmojis({}));

  it('covers every emoji used by the bot with an asset entry', () => {
    const names = new Set(Object.keys(EMOJI_MANIFEST.emojis));
    for (const name of Object.values(EMOJI_MANIFEST.chars)) expect(names.has(name)).toBe(true);
    for (const name of names) expect(name).toMatch(/^m_[a-z0-9_]{1,30}$/);
    expect(EMOJI_MANIFEST.keys.currency).toBe('m_mint');
  });

  it('leaves text untouched until emojis are uploaded', () => {
    expect(richText('🏦 Bank → ok')).toBe('🏦 Bank → ok');
    expect(componentEmoji('bank')).toBe('🏦');
    expect(customEmoji('currency')).toBeNull();
  });

  it('swaps Unicode emojis for custom markup but keeps typographic symbols', () => {
    const ids = uploadAll();
    const text = richText('🏦 Bank → ⚠️ warning ⚠ ✅ done');
    expect(text).toContain(`<:m_bank:${ids.m_bank}>`);
    expect(text).toContain(`<:m_warning:${ids.m_warning}>`);
    expect(text).toContain('→');
    expect(text).not.toContain('🏦');
    expect(customEmoji('currency')).toBe(`<:m_mint:${ids.m_mint}>`);
    expect(componentEmoji('bank')).toEqual({ id: ids.m_bank, name: 'm_bank' });
  });

  it('renders ▰▱ runs as custom progress bar pieces', () => {
    const ids = uploadAll();
    const text = richText('▰▰▰▱▱');
    expect(text.startsWith(`<:m_bar_l_on:${ids.m_bar_l_on}>`)).toBe(true);
    expect(text.endsWith(`<:m_bar_r_off:${ids.m_bar_r_off}>`)).toBe(true);
    expect(text.match(/<:m_bar_/g)).toHaveLength(5);
  });

  it('upgrades buttons and select options in view()', () => {
    const ids = uploadAll();
    const payload = view(
      card({
        title: '🎰 Casino',
        body: ['Spin the 🎲'],
        rows: [
          [button({ id: 'a', label: '🎲 Roll' }), button({ id: 'b', label: 'Lock', emoji: '🔒' })],
          row(
            select({
              id: 's',
              options: [
                { label: '🍞 Bread', value: 'bread' },
                { label: 'Fish', value: 'f', emoji: '🐟' },
              ],
            }),
          ),
        ],
      }),
    );
    const report = inspectPayload(payload);
    expect(report.problems).toEqual([]);
    const json = JSON.stringify(report.json);
    expect(json).toContain(`<:m_slot_machine:${ids.m_slot_machine}>`);
    expect(json).toContain(
      `"emoji":{"id":"${ids.m_game_die}","name":"m_game_die","animated":false},"style":2,"custom_id":"a","label":"Roll"`,
    );
    expect(json).toContain(`"id":"${ids.m_locked}"`);
    expect(json).toContain('"label":"Bread"');
    expect(json).toContain(`"id":"${ids.m_fish}"`);
  });

  it('falls back to Unicode when custom markup would exceed the 4000 character limit', () => {
    uploadAll();
    const crowded = '🏦'.repeat(900);
    const payload = view(card({ title: 'Crowded', body: [crowded, 'short ✅'] }));
    const report = inspectPayload(payload);
    expect(report.textLength).toBeLessThanOrEqual(4000);
    expect(JSON.stringify(report.json)).toContain('🏦🏦🏦');
    expect(JSON.stringify(report.json)).toContain('<:m_check_mark_button:');
  });
});
