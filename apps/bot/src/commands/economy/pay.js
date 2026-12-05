import { ledger, sessions, setting, users, ValidationError } from '@mintora/core';
import { previewTransfer, sendMoney } from '@mintora/core/economy/transfer.js';
import { alert, button, card, view } from '@mintora/discord-ui';
import { defineCommand, o } from '../../framework/define.js';
import { displayName, economyFooter, parseAmountInput } from '../../lib/ui.js';

export async function confirmView(ctx, target, amount, note) {
  const { t, f } = ctx;
  const sender = await users.getUser(ctx.userId);
  const preview = await previewTransfer({ sender, amount });
  const session = await sessions.createSession(null, {
    userId: ctx.userId,
    kind: 'pay',
    state: { to: target.id, amount: amount.toString(), note },
    ttlMs: 2 * 60_000,
  });
  const newAccount = preview.rate > setting('taxes').transfer;
  return view(
    card({
      accent: 'economy',
      icon: '💸',
      title: t('economy:pay.confirm_title'),
      thumbnail: target.displayAvatarURL({ size: 128, extension: 'png' }),
      body: [
        {
          fields: [
            [`👤 ${t('economy:pay.to')}`, `${target} · ${displayName(ctx, target)}`],
            [`💵 ${t('economy:pay.amount')}`, f.money(amount)],
            [`🧾 ${t('economy:pay.tax', { rate: f.pct(preview.rate) })}`, f.money(preview.tax)],
            [`💳 ${t('economy:pay.total')}`, f.money(preview.total, { bold: true })],
            note ? [`📝 ${t('economy:pay.note')}`, `> ${note}`] : null,
          ],
        },
        `-# ${t('economy:pay.limit')}: ${t('economy:pay.limit_value', { used: f.money(preview.used), limit: f.money(preview.limit) })}`,
        newAccount
          ? `-# ℹ️ ${t('economy:pay.new_account_hint', { days: setting('taxes').newAccountDays })}`
          : null,
      ],
      rows: [
        [
          button({
            id: ctx.id('ok', session.id),
            label: t('economy:pay.send'),
            emoji: '✅',
            style: 'success',
          }),
          button({ id: ctx.id('no', session.id), label: t('common:cancel') }),
        ],
      ],
      footer: economyFooter(ctx),
    }),
    { ephemeral: true },
  );
}

export default defineCommand({
  name: 'pay',
  module: 'economy',
  guards: { feature: 'pay' },
  options: [o.user('user', { required: true }), o.amount('amount'), o.string('note', { maxLength: 200 })],
  async run(ctx) {
    const target = ctx.userOption('user', true);
    if (target.bot) throw new ValidationError('errors:bot_target');
    if (target.id === ctx.userId) throw new ValidationError('errors:self_target');
    const { wallet } = await ledger.getUserBalances(null, ctx.userId);
    const amount = parseAmountInput(ctx.str('amount', true), wallet);
    return ctx.reply(await confirmView(ctx, target, amount, ctx.str('note')));
  },
  components: {
    async ok(ctx) {
      const session = await sessions.requireActiveSession(null, ctx.args[0], {
        userId: ctx.userId,
        kind: 'pay',
      });
      await sessions.closeSession(null, session.id);
      const result = await sendMoney({
        senderId: ctx.userId,
        recipientId: session.state.to,
        amount: BigInt(session.state.amount),
        note: session.state.note,
        operationId: ctx.interaction.id,
        guildId: ctx.guildId,
      });
      await ctx.update(
        view(
          alert(
            'success',
            ctx.t('economy:pay.sent_title'),
            ctx.t('economy:pay.sent', {
              amount: ctx.f.money(result.amount),
              user: `<@${session.state.to}>`,
              tax: ctx.f.money(result.tax),
            }),
          ),
        ),
      );
      // A plain channel message, not a follow-up: the confirmation above is
      // ephemeral, and a public follow-up to it shows up in the channel as a
      // reply to a deleted message ("Original message was deleted").
      if (ctx.interaction.channel?.isSendable?.()) {
        await ctx.interaction.channel
          .send({
            ...view(
              alert(
                'success',
                ctx.t('economy:pay.sent_title'),
                ctx.t('economy:pay.sent', {
                  amount: ctx.f.money(result.amount),
                  user: `<@${session.state.to}>`,
                  tax: ctx.f.money(result.tax),
                }),
              ),
            ),
            allowedMentions: { users: [session.state.to] },
          })
          .catch(() => {});
      }
    },
    async no(ctx) {
      await sessions.closeSession(null, ctx.args[0], 'cancelled').catch(() => {});
      return ctx.update(view(alert('info', ctx.t('common:cancelled'))));
    },
  },
});
