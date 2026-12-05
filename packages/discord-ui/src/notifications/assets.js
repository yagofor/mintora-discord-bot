import { card, view } from '../layout.js';
import { registerNotification } from '../notifier.js';

registerNotification('auction_sold', ({ itemKey, quantity, amount }, { t, f }) =>
  view(
    card({
      accent: 'assets',
      icon: '🔨',
      title: t('assets:auction.notify_title'),
      body: [
        t('assets:auction.notify', {
          item: t(`items:${itemKey}.name`),
          qty: quantity,
          amount: f.money(BigInt(amount ?? 0)),
        }),
      ],
    }),
  ),
);

registerNotification('referral_reward', ({ friend, amount }, { t, f }) =>
  view(
    card({
      accent: 'social',
      icon: '🤝',
      title: t('assets:referral.notify_title'),
      body: [t('assets:referral.notify', { friend: `<@${friend}>`, amount: f.money(BigInt(amount ?? 0)) })],
    }),
  ),
);
