import { card, view } from '../layout.js';
import { registerNotification } from '../notifier.js';

registerNotification('loan_overdue', ({ loan, graceDays }, { t, f }) =>
  view(
    card({
      accent: 'warning',
      icon: '⚠️',
      title: t('bank:notify.overdue_title'),
      body: [t('bank:notify.overdue', { amount: f.money(BigInt(loan.outstanding)), days: graceDays })],
    }),
  ),
);

registerNotification('loan_default', ({ seized, writtenOff }, { t, f }) =>
  view(
    card({
      accent: 'danger',
      icon: '🚫',
      title: t('bank:notify.default_title'),
      body: [
        t('bank:notify.default', { seized: f.money(BigInt(seized)), written: f.money(BigInt(writtenOff)) }),
      ],
    }),
  ),
);

registerNotification('deposit_matured', ({ principal, interest }, { t, f }) =>
  view(
    card({
      accent: 'success',
      icon: '🔓',
      title: t('bank:notify.matured_title'),
      body: [
        t('bank:notify.matured', {
          principal: f.money(BigInt(principal)),
          interest: f.money(BigInt(interest)),
        }),
      ],
    }),
  ),
);

registerNotification('robbed', ({ robberId, success, padlock, stolen, insured, fine }, { t, f }) =>
  view(
    card({
      accent: success ? 'danger' : 'success',
      icon: success ? '🦹' : '🛡️',
      title: t(success ? 'crime:notify.robbed_title' : 'crime:notify.defended_title'),
      body: [
        success
          ? t('crime:notify.robbed', { robber: `<@${robberId}>`, amount: f.money(BigInt(stolen)) })
          : t(padlock ? 'crime:notify.padlock' : 'crime:notify.defended', {
              robber: `<@${robberId}>`,
              fine: f.money(BigInt(fine)),
            }),
        BigInt(insured ?? 0) > 0n
          ? `☂️ ${t('crime:rob.insured', { amount: f.money(BigInt(insured)) })}`
          : null,
        success ? `-# ${t('crime:notify.tip')}` : null,
      ],
    }),
  ),
);

registerNotification('ipo_allocated', ({ name, ticker, shares, refund }, { t, f }) =>
  view(
    card({
      accent: 'stocks',
      icon: '🔔',
      title: t('stocks:notify.ipo_title'),
      body: [
        t('stocks:notify.ipo', { name, ticker, shares: f.num(shares), refund: f.money(BigInt(refund)) }),
      ],
    }),
  ),
);
