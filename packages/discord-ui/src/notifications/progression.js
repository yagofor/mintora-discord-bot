import { card, view } from '../layout.js';
import { registerNotification } from '../notifier.js';

const REMINDER_ICONS = { daily: '🎁', energy: '⚡' };

registerNotification('reminder', ({ kind }, { t }) =>
  view(
    card({
      accent: 'level',
      icon: REMINDER_ICONS[kind] ?? '⏰',
      title: t(`progress:reminders.${kind}_title`),
      body: [t(`progress:reminders.${kind}`), `-# ${t('progress:reminders.footer')}`],
    }),
  ),
);

registerNotification('season_prize', ({ rank, amount, season }, { t, f }) =>
  view(
    card({
      accent: 'level',
      icon: rank === 1 ? '🏆' : '🎆',
      title: t('progress:season.prize_title', { season }),
      body: [t('progress:season.prize', { rank, amount: f.money(BigInt(amount ?? 0)) })],
    }),
  ),
);
