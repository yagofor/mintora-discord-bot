import { card, view } from '../layout.js';
import { registerNotification } from '../notifier.js';

registerNotification('giveaway_won', ({ title, coins, item }, { t, f }) => {
  const coinAmount = BigInt(coins ?? 0);
  const rewards = [
    coinAmount > 0n ? `💰 **${f.money(coinAmount)}**` : null,
    item ? `🎁 **${t(`items:${item}.name`)}**` : null,
  ].filter(Boolean);
  return view(
    card({
      accent: 'success',
      icon: '🎉',
      title: t('support:giveaways.notify_title'),
      body: [t('support:giveaways.notify', { title }), rewards.length ? rewards.join(' · ') : null],
    }),
  );
});
