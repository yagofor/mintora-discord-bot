import { items as itemsService, sessions, users, ValidationError } from '@mintora/core';
import { cancelTrade, confirmTrade, startTrade, updateOffer } from '@mintora/core/assets/trade.js';
import { getItem, itemLabel, itemName } from '@mintora/core/items/index.js';
import { alert, button, card, modal, select, view } from '@mintora/discord-ui';
import { defineCommand, o } from '../../framework/define.js';
import { balances, parseAmountInput } from '../../lib/ui.js';

/** The trade window message is edited through the interaction that opened it (same shard). */
const windows = new Map();

function offerText(ctx, offer) {
  const lines = offer.items.map((line) => `• ${itemLabel(getItem(line.key), ctx.t, line.qty)}`);
  if (offer.coins !== '0') lines.push(`• 💰 ${ctx.f.money(BigInt(offer.coins))}`);
  return lines.join('\n') || `-# ${ctx.t('assets:trade.nothing')}`;
}

export function tradeView(ctx, session) {
  const { t } = ctx;
  const state = session.state;
  const [a, b] = [session.userId, state.partner];
  const side = (id) => `${state.confirmed?.[id] ? '✅' : '⏳'} <@${id}>\n${offerText(ctx, state.offers[id])}`;
  if (session.status !== 'active') {
    const done = session.status === 'settled';
    return view(
      card({
        accent: done ? 'success' : 'neutral',
        icon: '🤝',
        title: t(done ? 'assets:trade.done' : 'assets:trade.cancelled'),
        body: [side(a), side(b)],
      }),
      { mentions: { users: [] } },
    );
  }
  return view(
    card({
      accent: 'social',
      icon: '🤝',
      title: t('assets:trade.title'),
      subtitle: t('assets:trade.subtitle', { when: ctx.f.rel(session.expiresAt) }),
      body: [side(a), '---', side(b), `-# ${t('assets:trade.hint')}`],
      rows: [
        [
          button({ id: ctx.publicId('item', session.id), label: t('assets:trade.add_item'), emoji: '➕' }),
          button({ id: ctx.publicId('coins', session.id), label: t('assets:trade.add_coins'), emoji: '💰' }),
          button({ id: ctx.publicId('clear', session.id), label: t('assets:trade.clear'), emoji: '🧹' }),
        ],
        [
          button({
            id: ctx.publicId('ok', session.id),
            label: t('assets:trade.confirm'),
            emoji: '✅',
            style: 'success',
          }),
          button({
            id: ctx.publicId('no', session.id),
            label: t('common:cancel'),
            emoji: '✖️',
            style: 'danger',
          }),
        ],
      ],
    }),
    { mentions: { users: [state.partner] } },
  );
}

async function refreshWindow(session) {
  const opener = windows.get(session.id);
  if (!opener) return;
  try {
    await opener.interaction.editReply(tradeView(opener, session));
  } catch {
    windows.delete(session.id);
  }
  if (session.status !== 'active') windows.delete(session.id);
}

async function participantSession(ctx, sessionId) {
  const session = await sessions.requireActiveSession(null, sessionId, { kind: 'trade' });
  if (![session.userId, session.state.partner].includes(ctx.userId))
    throw new ValidationError('errors:not_your_session');
  return session;
}

export default defineCommand({
  name: 'trade',
  module: 'trade',
  guards: { level: 8, feature: 'trade', guildOnly: true },
  options: [o.user('user', { required: true })],
  async run(ctx) {
    const target = ctx.userOption('user', true);
    if (target.bot) throw new ValidationError('errors:bot_target');
    await users.ensureUser(target);
    const session = await startTrade({
      userId: ctx.userId,
      partnerId: target.id,
      guildId: ctx.guildId,
      channelId: ctx.interaction.channelId,
    });
    windows.set(session.id, ctx);
    return ctx.reply(tradeView(ctx, session));
  },
  components: {
    async item(ctx) {
      const session = await participantSession(ctx, ctx.args[0]);
      const rows = await itemsService.getInventory(null, ctx.userId);
      const seen = new Set();
      const options = rows
        .map((row) => ({ row, item: getItem(row.itemKey) }))
        .filter(({ item }) => item?.tradeable && !seen.has(item.key) && seen.add(item.key))
        .slice(0, 25)
        .map(({ row, item }) => ({
          label: `${itemName(item, ctx.t)}${item.stackable ? ` ×${row.quantity}` : ''}`.slice(0, 100),
          value: item.key,
          emoji: item.emoji,
        }));
      if (!options.length)
        return ctx.reply(view(alert('info', ctx.t('assets:auction.nothing_to_sell')), { ephemeral: true }));
      return ctx.reply(
        view(
          card({
            accent: 'social',
            icon: '➕',
            title: ctx.t('assets:trade.add_item'),
            rows: [
              [select({ id: ctx.id('pick', session.id), placeholder: ctx.t('assets:trade.pick'), options })],
            ],
          }),
          {
            ephemeral: true,
          },
        ),
      );
    },
    async pick(ctx) {
      const [sessionId] = ctx.args;
      const item = getItem(ctx.values[0]);
      if (!item.stackable) {
        const session = await updateOffer({ sessionId, userId: ctx.userId, itemKey: item.key, quantity: 1 });
        await refreshWindow(session);
        return ctx.update(
          view(alert('success', ctx.t('assets:trade.added', { item: itemLabel(item, ctx.t, 1) })), {
            ephemeral: true,
          }),
        );
      }
      return ctx.showModal(
        modal({
          id: ctx.id('qty', sessionId, item.key),
          title: itemName(item, ctx.t).slice(0, 45),
          fields: [{ id: 'qty', label: ctx.t('assets:trade.qty_label'), placeholder: '1', max: 6 }],
        }),
      );
    },
    async coins(ctx) {
      const session = await participantSession(ctx, ctx.args[0]);
      return ctx.showModal(
        modal({
          id: ctx.id('coinsq', session.id),
          title: ctx.t('assets:trade.add_coins'),
          fields: [{ id: 'amount', label: ctx.t('economy:pay.amount'), placeholder: '0', max: 20 }],
        }),
      );
    },
    async clear(ctx) {
      const session = await updateOffer({ sessionId: ctx.args[0], userId: ctx.userId, clear: true });
      return ctx.update(tradeView(ctx, session));
    },
    async ok(ctx) {
      const result = await confirmTrade({ sessionId: ctx.args[0], userId: ctx.userId });
      if (result.done) windows.delete(result.session.id);
      return ctx.update(tradeView(ctx, result.session));
    },
    async no(ctx) {
      const session = await cancelTrade({ sessionId: ctx.args[0], userId: ctx.userId });
      windows.delete(session.id);
      return ctx.update(tradeView(ctx, session));
    },
  },
  modals: {
    async qty(ctx) {
      const [sessionId, key] = ctx.args;
      const quantity = Number.parseInt(String(ctx.field('qty') ?? ''), 10);
      if (!(quantity >= 0)) throw new ValidationError('errors:invalid_amount');
      const session = await updateOffer({ sessionId, userId: ctx.userId, itemKey: key, quantity });
      await refreshWindow(session);
      return ctx.update(
        view(
          alert('success', ctx.t('assets:trade.added', { item: itemLabel(getItem(key), ctx.t, quantity) })),
          { ephemeral: true },
        ),
      );
    },
    async coinsq(ctx) {
      const [sessionId] = ctx.args;
      const { wallet } = await balances(ctx.userId);
      const raw = String(ctx.field('amount') ?? '').trim();
      const coins = raw === '0' ? 0n : parseAmountInput(raw, wallet);
      const session = await updateOffer({ sessionId, userId: ctx.userId, coins });
      await refreshWindow(session);
      return ctx.reply(
        view(alert('success', ctx.t('assets:trade.coins_set', { amount: ctx.f.money(coins) })), {
          ephemeral: true,
        }),
      );
    },
  },
});
