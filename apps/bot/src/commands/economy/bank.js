import { ledger, monetary, users } from '@mintora/core';
import { bankOverview, deposit, withdraw } from '@mintora/core/economy/bank.js';
import { alert, button, card, view } from '@mintora/discord-ui';
import { defineCommand, o } from '../../framework/define.js';
import { amountModal, economyFooter, mention, parseAmountInput } from '../../lib/ui.js';

export async function bankView(ctx) {
  const { t, f } = ctx;
  const user = await users.getUser(ctx.userId);
  const data = await bankOverview(user);
  const state = monetary.monetarySnapshot();
  const real = await monetary.realDepositRate().catch(() => null);
  return view(
    card({
      accent: 'bank',
      icon: '🏦',
      title: t('economy:bank.title'),
      subtitle: t('economy:bank.subtitle'),
      body: [
        {
          fields: [
            [`👛 ${t('economy:bank.wallet')}`, f.money(data.wallet)],
            [`🏦 ${t('economy:bank.balance')}`, f.money(data.bank)],
            [
              `📦 ${t('economy:bank.capacity')}`,
              `${f.money(data.capacity)}\n-# ${f.bar(Number(data.bank), Number(data.capacity), 12)}`,
            ],
            [
              `📈 ${t('economy:bank.rate')}`,
              [
                t('economy:bank.rate_value', { rate: f.fixed(data.rates.deposit) }),
                real
                  ? `-# ${t('economy:bank.real_rate', { rate: `${real.real >= 0 ? '+' : ''}${f.fixed(real.real)}` })}`
                  : null,
              ]
                .filter(Boolean)
                .join('\n'),
            ],
            [
              `💵 ${t('economy:bank.interest')}`,
              t('economy:bank.interest_value', { amount: f.money(data.dailyInterest) }),
            ],
            [
              `🔐 ${t('economy:bank.term')}`,
              t('economy:bank.term_value', { count: data.termCount, amount: f.money(data.termTotal) }),
            ],
          ],
          inline: true,
        },
        '---',
        `-# 🏛️ ${t('economy:bank.policy', { rate: f.fixed(state.policyRate) })} · ${t('economy:bank.capacity_hint')}`,
        `-# ${mention('loan')} · ${mention('deposits')} · ${mention('insurance')} · ${mention('deposit')} · ${mention('withdraw')}`,
      ],
      rows: [
        [
          button({
            id: ctx.id('depall'),
            label: ctx.t('economy:balance.deposit_all'),
            emoji: '📥',
            style: 'success',
            disabled: data.wallet <= 0n,
          }),
          button({ id: ctx.id('dep'), label: t('economy:balance.deposit'), emoji: '🏦' }),
          button({
            id: ctx.id('wd'),
            label: t('economy:balance.withdraw'),
            emoji: '📤',
            disabled: data.bank <= 0n,
          }),
          button({ id: ctx.id('refresh'), emoji: '🔄' }),
        ],
      ],
      footer: economyFooter(ctx),
    }),
  );
}

async function doDeposit(ctx, raw) {
  const { wallet } = await ledger.getUserBalances(null, ctx.userId);
  const amount = parseAmountInput(raw, wallet);
  const result = await deposit({
    userId: ctx.userId,
    amount,
    operationId: ctx.interaction.id,
    guildId: ctx.guildId,
  });
  return ctx.t(result.capped ? 'economy:bank.deposited_capped' : 'economy:bank.deposited', {
    amount: ctx.f.money(result.amount),
  });
}

async function doWithdraw(ctx, raw) {
  const { bank } = await ledger.getUserBalances(null, ctx.userId);
  const amount = parseAmountInput(raw, bank);
  const result = await withdraw({
    userId: ctx.userId,
    amount,
    operationId: ctx.interaction.id,
    guildId: ctx.guildId,
  });
  return ctx.t('economy:bank.withdrawn', { amount: ctx.f.money(result.amount) });
}

const bankComponents = {
  async refresh(ctx) {
    return ctx.update(await bankView(ctx));
  },
  async depall(ctx) {
    await doDeposit(ctx, 'all');
    return ctx.update(await bankView(ctx));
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
};

export default [
  defineCommand({
    name: 'bank',
    module: 'economy',
    async run(ctx) {
      return ctx.reply(await bankView(ctx));
    },
    components: bankComponents,
    modals: {
      async depm(ctx) {
        await doDeposit(ctx, ctx.field('amount'));
        return ctx.update(await bankView(ctx));
      },
      async wdm(ctx) {
        await doWithdraw(ctx, ctx.field('amount'));
        return ctx.update(await bankView(ctx));
      },
    },
  }),
  defineCommand({
    name: 'deposit',
    module: 'economy',
    options: [o.amount('amount')],
    async run(ctx) {
      const message = await doDeposit(ctx, ctx.str('amount', true));
      return ctx.reply(view(alert('success', ctx.t('economy:bank.title'), message)));
    },
  }),
  defineCommand({
    name: 'withdraw',
    module: 'economy',
    options: [o.amount('amount', { amountSource: 'bank' })],
    async run(ctx) {
      const message = await doWithdraw(ctx, ctx.str('amount', true));
      return ctx.reply(view(alert('success', ctx.t('economy:bank.title'), message)));
    },
  }),
];
