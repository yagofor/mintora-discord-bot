import { button } from '../components.js';
import { card, view } from '../layout.js';
import { registerNotification } from '../notifier.js';

const REMINDER_ICONS = { daily: '🎁', energy: '⚡', vote: '🗳️' };

registerNotification('reminder', ({ kind, meta }, { t }) =>
  view(
    card({
      accent: 'level',
      icon: REMINDER_ICONS[kind] ?? '⏰',
      title: t(`progress:reminders.${kind}_title`),
      body: [t(`progress:reminders.${kind}`), `-# ${t('progress:reminders.footer')}`],
      rows: meta?.url ? [[button({ url: meta.url, label: t('progress:vote.button'), emoji: '🗳️' })]] : [],
    }),
  ),
);

registerNotification('vote_thanks', ({ coins, energy, crate, streak, weight, url }, { t, f }) =>
  view(
    card({
      accent: 'success',
      icon: '💚',
      title: t('progress:vote.notify_title'),
      body: [
        [
          t('progress:vote.notify', { coins: f.money(BigInt(coins ?? 0)), energy: f.num(energy ?? 0) }),
          crate ? `🎁 ${t('progress:vote.notify_crate', { crate: t(`items:${crate}.name`) })}` : null,
          Number(weight) > 1 ? `✨ ${t('progress:vote.notify_weekend')}` : null,
        ]
          .filter(Boolean)
          .join('\n'),
        `-# 🔥 ${t('progress:vote.notify_streak', { streak: f.num(streak ?? 1) })}`,
      ],
      rows: url ? [[button({ url, label: t('progress:vote.button'), emoji: '🗳️' })]] : [],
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
