import { describe, expect, it } from 'vitest';
import { formatter, inspectPayload, renderNotification } from '../src/index.js';

const ban = {
  id: 42,
  userId: '123456789012345678',
  reason: 'Alt account farming',
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  appealable: true,
  moderatorId: '1',
};

describe('notifications', () => {
  it.each(['en', 'tr'])('ban DM renders a valid Components V2 payload (%s)', (locale) => {
    const payload = renderNotification('ban', {
      ban,
      locale,
      botName: 'Mintora',
      supportInvite: 'https://discord.gg/x',
    });
    const report = inspectPayload(payload);
    expect(report.problems).toEqual([]);
    expect(JSON.stringify(report.json)).toContain('Alt account farming');
    expect(JSON.stringify(report.json)).toContain('appeal:open:123456789012345678:42');
  });

  it('staff appeal card has decision buttons', () => {
    const payload = renderNotification('staff.appeal', {
      appeal: { id: 7, userId: '1', text: 'I promise I did not cheat at all.' },
      ban,
      locale: 'en',
    });
    expect(inspectPayload(payload).ok).toBe(true);
  });

  it.each(['en', 'tr'])('giveaway_won DM renders a valid Components V2 payload (%s)', (locale) => {
    for (const data of [
      { title: 'Daily giveaway', coins: '5000', item: null },
      { title: 'Crate drop', coins: '0', item: 'crate_common' },
      { title: 'Mega giveaway', coins: '25000', item: 'crate_rare' },
    ]) {
      const payload = renderNotification('giveaway_won', { ...data, locale });
      const report = inspectPayload(payload);
      expect(report.problems).toEqual([]);
      const raw = JSON.stringify(report.json);
      expect(raw).toContain(data.title);
      expect(raw).not.toContain('support:giveaways');
    }
  });
});

describe('formatter', () => {
  it('formats money per locale', () => {
    expect(formatter('en').money(1234567n)).toContain('1,234,567');
    expect(formatter('tr').money(1234567n)).toContain('1.234.567');
    expect(formatter('de').money(1234567n)).toContain('1.234.567');
    expect(formatter('en').money(-50n)).toContain('−50');
  });

  it('renders progress bars and deltas', () => {
    const f = formatter('en');
    expect(f.bar(5, 10, 10)).toBe('▰▰▰▰▰▱▱▱▱▱');
    expect(f.delta(0.05)).toMatch(/^📈 \+5/);
    expect(f.delta(-0.02)).toMatch(/^📉 −2/);
  });
});
