import { ledger, monetary, networth, users } from '@mintora/core';
import { capacityOf, deposit, withdraw } from '@mintora/core/economy/bank.js';
import { button, card, view } from '@mintora/discord-ui';
import { defineCommand, o } from '../../framework/define.js';
import { amountModal, displayName, economyFooter, parseAmountInput } from '../../lib/ui.js';

export async function balanceView(ctx, target) {
  const { t, f } = ctx;
  const own = target.id === ctx.userId;
  const user = own ? await users.getUser(ctx.userId) : await users.ensureUserById(target.id);
  const balances = await ledger.getUserBalances(null, target.id);
  const worth = await networth.refreshNetWorth(null, target.id);
  const capacity = await capacityOf(null, user);
  const cpi = monetary.monetarySnapshot().cpi;
  const real = (worth.total * 100n) / BigInt(Math.max(1, Math.round(cpi)));
  const rows = own
    ? [
        [
          button({
            id: ctx.id('depall'),
            label: t('economy:balance.deposit_all'),
            emoji: '📥',
            style: 'success',
            disabled: balances.wallet <= 0n,
          }),
          button({ id: ctx.id('dep'), label: t('economy:balance.deposit'), emoji: '🏦' }),
          button({
            id: ctx.id('wd'),
            label: t('economy:balance.withdraw'),
            emoji: '📤',
            disabled: balances.bank <= 0n,
          }),
          button({ id: ctx.id('refresh'), emoji: '🔄' }),
        ],
      ]
    : [];
  const extras = [worth.portfolio, worth.property, worth.business, worth.debt].some((value) => value > 0n)
    ? `-# ${t('economy:balance.breakdown', {
        portfolio: f.money(worth.portfolio, { compact: 'auto' }),
        property: f.money(worth.property, { compact: 'auto' }),
        business: f.money(worth.business, { compact: 'auto' }),
        debt: f.money(worth.debt, { compact: 'auto' }),
      })}`
    : null;
  return view(
    card({
      accent: 'economy',
      icon: '💰',
      title: t('economy:balance.title', { name: displayName(ctx, target) }),
      subtitle: t('economy:balance.subtitle', { level: user.level, streak: user.dailyStreak }),
      thumbnail: target.displayAvatarURL({ size: 128, extension: 'png' }),
      body: [
        [
          `👛 **${t('economy:balance.wallet')}** · ${f.money(balances.wallet)}`,
          `🏦 **${t('economy:balance.bank')}** · ${f.money(balances.bank)} / ${f.money(capacity, { compact: 'auto' })}`,
          `-# ${f.bar(Number(balances.bank), Number(capacity), 12)} ${f.pct(Number(balances.bank) / Math.max(1, Number(capacity)), true)}`,
        ].join('\n'),
        '---',
        [
          `💎 **${t('economy:balance.networth')}** · ${f.money(worth.total)}`,
          `🛒 **${t('economy:balance.real_value')}** · ${t('economy:balance.real_value_hint', { amount: f.money(real) })}`,
        ].join('\n'),
        extras,
        own && balances.wallet > 0n ? `-# ⚠️ ${t('economy:balance.wallet_risk')}` : null,
      ],
      rows,
      footer: economyFooter(ctx),
    }),
  );
}

export default defineCommand({
  name: 'balance',
  module: 'economy',
  options: [o.user('user')],
  async run(ctx) {
    const target = ctx.userOption('user') ?? ctx.discordUser;
    if (target.bot) return ctx.reply(await balanceView(ctx, ctx.discordUser));
    return ctx.reply(await balanceView(ctx, target));
  },
  components: {
    async refresh(ctx) {
      return ctx.update(await balanceView(ctx, ctx.discordUser));
    },
    async depall(ctx) {
      const { wallet } = await ledger.getUserBalances(null, ctx.userId);
      if (wallet > 0n)
        await deposit({
          userId: ctx.userId,
          amount: wallet,
          operationId: ctx.interaction.id,
          guildId: ctx.guildId,
        });
      return ctx.update(await balanceView(ctx, ctx.discordUser));
    },
    async dep(ctx) {
      return ctx.showModal(
        amountModal(ctx, {
          id: ctx.id('depm'),
          title: ctx.t('economy:bank.modal_deposit'),
          label: ctx.t('economy:bank.modal_amount'),
        }),
      );
    },
    async wd(ctx) {
      return ctx.showModal(
        amountModal(ctx, {
          id: ctx.id('wdm'),
          title: ctx.t('economy:bank.modal_withdraw'),
          label: ctx.t('economy:bank.modal_amount'),
        }),
      );
    },
  },
  modals: {
    async depm(ctx) {
      const { wallet } = await ledger.getUserBalances(null, ctx.userId);
      const amount = parseAmountInput(ctx.field('amount'), wallet);
      await deposit({ userId: ctx.userId, amount, operationId: ctx.interaction.id, guildId: ctx.guildId });
      return ctx.update(await balanceView(ctx, ctx.discordUser));
    },
    async wdm(ctx) {
      const { bank } = await ledger.getUserBalances(null, ctx.userId);
      const amount = parseAmountInput(ctx.field('amount'), bank);
      await withdraw({ userId: ctx.userId, amount, operationId: ctx.interaction.id, guildId: ctx.guildId });
      return ctx.update(await balanceView(ctx, ctx.discordUser));
    },
  },
});
