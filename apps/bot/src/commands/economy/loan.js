import { ledger, users } from '@mintora/core';
import {
  breakDeposit,
  listDeposits,
  openDeposit,
  TERM_OPTIONS,
  termRate,
} from '@mintora/core/economy/deposits.js';
import {
  activePolicy,
  buyPolicy,
  POLICIES,
  POLICY_DAYS,
  premiumOf,
} from '@mintora/core/economy/insurance.js';
import {
  activeLoan,
  creditLimit,
  loanOffer,
  loanRate,
  repayLoan,
  TERMS,
  takeLoan,
} from '@mintora/core/economy/loans.js';
import { alert, button, card, select, view } from '@mintora/discord-ui';
import { defineCommand } from '../../framework/define.js';
import { amountModal, economyFooter, parseAmountInput } from '../../lib/ui.js';

const scoreLabel = (score) => (score >= 750 ? '🟢' : score >= 650 ? '🟡' : score >= 500 ? '🟠' : '🔴');

export async function loanView(ctx, { offerTerm = 7, offerShare = 0.5 } = {}) {
  const { t, f } = ctx;
  const user = await users.getUser(ctx.userId);
  const loan = await activeLoan(null, ctx.userId);
  const limit = creditLimit(user);
  const body = [
    `${scoreLabel(user.creditScore)} **${t('bank:loan.score')}** · ${user.creditScore} / 850 ${f.bar(user.creditScore - 300, 550, 10)}`,
    `💳 **${t('bank:loan.limit')}** · ${f.money(limit)} · 📊 ${t('bank:loan.rate', { rate: f.fixed(loanRate(user.creditScore)) })}`,
  ];
  const rows = [];
  if (loan) {
    body.push(
      '---',
      [
        `**${t('bank:loan.current')}** · ${t(`bank:loan.status.${loan.status}`)}`,
        `💵 ${t('bank:loan.outstanding')}: **${f.money(loan.outstanding)}** (${t('bank:loan.principal')} ${f.money(loan.principal)})`,
        `⏳ ${t('bank:loan.due')}: ${f.rel(loan.dueAt)} · ${f.fixed(loan.rate)}% / ${t('admin:mint.day')}`,
        loan.status === 'overdue' ? `⚠️ ${t('bank:loan.overdue_hint')}` : null,
      ]
        .filter(Boolean)
        .join('\n'),
    );
    rows.push([
      button({ id: ctx.id('repayall'), label: t('bank:loan.repay_all'), emoji: '✅', style: 'success' }),
      button({ id: ctx.id('repay'), label: t('bank:loan.repay'), emoji: '💵' }),
    ]);
  } else {
    const amount = (limit * BigInt(Math.round(offerShare * 100))) / 100n;
    const offer = loanOffer(user, amount, offerTerm);
    body.push(
      '---',
      `**${t('bank:loan.offer')}** · ${f.money(amount)} · ${offerTerm} ${t('common:units.d')}\n${t('bank:loan.offer_line', { interest: f.money(offer.interest), total: f.money(offer.total) })}`,
      `-# ${t('bank:loan.hint')}`,
    );
    rows.push([
      select({
        id: ctx.id('term'),
        placeholder: t('bank:loan.choose_term'),
        options: TERMS.map((days) => ({
          label: `${days} ${t('common:units.d')}`,
          value: String(days),
          default: days === offerTerm,
        })),
      }),
    ]);
    rows.push([
      ...[0.25, 0.5, 1].map((share) =>
        button({
          id: ctx.id('share', offerTerm, share),
          label: `${Math.round(share * 100)}%`,
          style: share === offerShare ? 'primary' : 'secondary',
        }),
      ),
      button({
        id: ctx.id('take', offerTerm, offerShare),
        label: t('bank:loan.take'),
        emoji: '💳',
        style: 'success',
        disabled: amount <= 0n,
      }),
    ]);
  }
  return view(
    card({
      accent: 'bank',
      icon: '💳',
      title: t('bank:loan.title'),
      subtitle: t('bank:loan.subtitle'),
      body,
      rows,
      footer: economyFooter(ctx),
    }),
  );
}

export async function depositsView(ctx) {
  const { t, f } = ctx;
  const list = await listDeposits(null, ctx.userId);
  const lines = list.map(
    (deposit) =>
      `🔐 ${f.money(deposit.principal)} · ${f.fixed(deposit.rate)}%/${t('admin:mint.day')} · ${f.rel(deposit.maturesAt)}`,
  );
  return view(
    card({
      accent: 'bank',
      icon: '🔐',
      title: t('bank:term.title'),
      subtitle: t('bank:term.subtitle'),
      body: [
        TERM_OPTIONS.map(
          (days) =>
            `**${days} ${t('common:units.d')}** · ${f.fixed(termRate(days))}% / ${t('admin:mint.day')}`,
        ).join(' · '),
        '---',
        lines.join('\n') || t('bank:term.none'),
        `-# ${t('bank:term.hint')}`,
      ],
      rows: [
        TERM_OPTIONS.map((days) =>
          button({
            id: ctx.id('open', days),
            label: t('bank:term.open', { days }),
            emoji: '➕',
            style: 'primary',
          }),
        ),
        list.length
          ? [
              select({
                id: ctx.id('break'),
                placeholder: t('bank:term.break'),
                options: list.map((deposit) => ({
                  label: `${f.money(deposit.principal)} · ${deposit.termDays}d`,
                  value: String(deposit.id),
                })),
              }),
            ]
          : null,
      ],
      footer: economyFooter(ctx),
    }),
  );
}

export async function insuranceView(ctx) {
  const { t, f } = ctx;
  const user = await users.getUser(ctx.userId);
  const lines = [];
  const buttons = [];
  for (const type of Object.keys(POLICIES)) {
    const policy = await activePolicy(null, ctx.userId, type);
    lines.push(
      `${type === 'theft' ? '🛡️' : '🏢'} **${t(`bank:insurance.types.${type}.name`)}** · ${f.pct(POLICIES[type].coverage)} · ${f.money(premiumOf(user, type))} / ${POLICY_DAYS}${t('common:units.d')}\n-# ${t(`bank:insurance.types.${type}.desc`)} · ${policy ? t('bank:insurance.active_until', { until: f.rel(policy.expiresAt) }) : t('bank:insurance.inactive')}`,
    );
    buttons.push(
      button({
        id: ctx.id('buy', type),
        label: policy ? t('bank:insurance.extend') : t('bank:insurance.buy'),
        emoji: '☂️',
        style: 'success',
      }),
    );
  }
  return view(
    card({
      accent: 'bank',
      icon: '☂️',
      title: t('bank:insurance.title'),
      body: [lines.join('\n')],
      rows: [buttons],
      footer: economyFooter(ctx),
    }),
  );
}

export default [
  defineCommand({
    name: 'loan',
    module: 'economy',
    guards: { level: 10 },
    async run(ctx) {
      return ctx.reply(await loanView(ctx));
    },
    components: {
      async term(ctx) {
        return ctx.update(await loanView(ctx, { offerTerm: Number(ctx.values[0]) }));
      },
      async share(ctx) {
        return ctx.update(
          await loanView(ctx, { offerTerm: Number(ctx.args[0]), offerShare: Number(ctx.args[1]) }),
        );
      },
      async take(ctx) {
        const user = await users.getUser(ctx.userId);
        const amount = (creditLimit(user) * BigInt(Math.round(Number(ctx.args[1]) * 100))) / 100n;
        await takeLoan({
          userId: ctx.userId,
          amount,
          termDays: Number(ctx.args[0]),
          operationId: ctx.interaction.id,
        });
        return ctx.update(await loanView(ctx));
      },
      async repayall(ctx) {
        const loan = await activeLoan(null, ctx.userId);
        const { wallet } = await ledger.getUserBalances(null, ctx.userId);
        const amount = loan && wallet >= loan.outstanding ? loan.outstanding : wallet;
        await repayLoan({ userId: ctx.userId, amount, operationId: ctx.interaction.id });
        return ctx.update(await loanView(ctx));
      },
      async repay(ctx) {
        return ctx.showModal(
          amountModal(ctx, {
            id: ctx.id('repaym'),
            title: ctx.t('bank:loan.repay'),
            label: ctx.t('common:amount'),
          }),
        );
      },
    },
    modals: {
      async repaym(ctx) {
        const { wallet } = await ledger.getUserBalances(null, ctx.userId);
        await repayLoan({
          userId: ctx.userId,
          amount: parseAmountInput(ctx.field('amount'), wallet),
          operationId: ctx.interaction.id,
        });
        return ctx.update(await loanView(ctx));
      },
    },
  }),
  defineCommand({
    name: 'insurance',
    module: 'economy',
    guards: { level: 10 },
    async run(ctx) {
      return ctx.reply(await insuranceView(ctx));
    },
    components: {
      async buy(ctx) {
        await buyPolicy({ userId: ctx.userId, type: ctx.args[0], operationId: ctx.interaction.id });
        return ctx.update(await insuranceView(ctx));
      },
    },
  }),
  defineCommand({
    name: 'deposits',
    module: 'economy',
    guards: { level: 15 },
    async run(ctx) {
      return ctx.reply(await depositsView(ctx));
    },
    components: {
      async open(ctx) {
        return ctx.showModal(
          amountModal(ctx, {
            id: ctx.id('openm', ctx.args[0]),
            title: ctx.t('bank:term.open', { days: ctx.args[0] }),
            label: ctx.t('common:amount'),
          }),
        );
      },
      async break(ctx) {
        const result = await breakDeposit({
          userId: ctx.userId,
          depositId: ctx.values[0],
          operationId: ctx.interaction.id,
        });
        await ctx.update(await depositsView(ctx));
        return ctx.followUp(
          view(
            alert(
              'warning',
              ctx.t('bank:term.broken', {
                payout: ctx.f.money(result.payout),
                penalty: ctx.f.money(result.penalty),
              }),
            ),
            { ephemeral: true },
          ),
        );
      },
    },
    modals: {
      async openm(ctx) {
        const { bank } = await ledger.getUserBalances(null, ctx.userId);
        const amount = parseAmountInput(ctx.field('amount'), bank);
        const result = await openDeposit({
          userId: ctx.userId,
          amount,
          termDays: Number(ctx.args[0]),
          operationId: ctx.interaction.id,
        });
        await ctx.update(await depositsView(ctx));
        return ctx.followUp(
          view(
            alert(
              'success',
              ctx.t('bank:term.opened', {
                amount: ctx.f.money(amount),
                expected: ctx.f.money(result.expected),
              }),
            ),
            { ephemeral: true },
          ),
        );
      },
    },
  }),
];
