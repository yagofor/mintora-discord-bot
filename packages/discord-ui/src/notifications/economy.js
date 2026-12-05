import { card, view } from '../layout.js';
import { registerNotification } from '../notifier.js';

registerNotification('transfer_received', ({ senderId, senderName, amount, note }, { t, f }) =>
  view(
    card({
      accent: 'economy',
      icon: '💸',
      title: t('economy:pay.received_dm_title'),
      body: [
        t('economy:pay.received_dm', {
          sender: senderName ?? `<@${senderId}>`,
          amount: f.money(BigInt(amount)),
        }),
        note ? `> ${t('economy:pay.received_dm_note', { note })}` : null,
      ],
    }),
  ),
);

registerNotification('contract_payout', ({ item, amount, qty, fulfilled }, { t, f }) =>
  view(
    card({
      accent: fulfilled ? 'success' : 'work',
      icon: '📜',
      title: t(fulfilled ? 'work:contracts.payout_title' : 'work:contracts.payout_expired_title'),
      body: [
        t('work:contracts.payout', { amount: f.money(BigInt(amount)), qty, item: t(`items:${item}.name`) }),
      ],
    }),
  ),
);
