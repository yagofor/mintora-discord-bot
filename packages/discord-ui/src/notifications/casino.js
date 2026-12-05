import { card, view } from '../layout.js';
import { registerNotification } from '../notifier.js';

registerNotification('lottery_win', ({ amount, tickets, totalTickets }, { t, f }) =>
  view(
    card({
      accent: 'casino',
      icon: '🎟️',
      title: t('casino:lottery.notify_title'),
      body: [
        t('casino:lottery.notify', { amount: f.money(BigInt(amount)) }),
        tickets
          ? `-# ${t('casino:lottery.notify_odds', { tickets: f.num(tickets), total: f.num(totalTickets ?? tickets) })}`
          : null,
      ],
    }),
  ),
);
