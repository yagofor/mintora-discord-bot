import { card, view } from '../layout.js';
import { registerNotification } from '../notifier.js';

registerNotification('staff.alert', ({ title, body }) =>
  view(card({ accent: 'danger', title, body: [body] })),
);

registerNotification('staff.security', ({ flag }) =>
  view(
    card({
      accent: 'warning',
      icon: '🕵️',
      title: `Security flag: ${flag.kind}`,
      body: [
        `<@${flag.userId}> \`${flag.userId}\` · severity **${flag.severity}**`,
        `\`\`\`json\n${JSON.stringify(flag.details).slice(0, 800)}\n\`\`\``,
      ],
      footer: `#${flag.id}`,
    }),
  ),
);

registerNotification('wealth_tax', ({ amount, threshold, rate }, { t, f }) =>
  view(
    card({
      accent: 'economy',
      icon: '🧾',
      title: t('economy:wealth_tax.title'),
      body: [
        t('economy:wealth_tax.body', {
          amount: f.money(BigInt(amount)),
          threshold: f.money(BigInt(threshold), { compact: true }),
          rate: f.pct(rate),
        }),
        `-# ${t('economy:wealth_tax.hint')}`,
      ],
    }),
  ),
);
