import { addItem } from '@mintora/core/items/index.js';
import { post, sys, wallet } from '@mintora/core/ledger/index.js';
import { getSession } from '@mintora/core/sessions/index.js';
import { getUser, updateUser } from '@mintora/core/users/index.js';
import { inspectPayload } from '@mintora/discord-ui';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  closeDb,
  createTestUser,
  dbAvailable,
  getDb,
  resetDatabase,
} from '../../../packages/core/test/helpers.js';
import auction from '../src/commands/assets/auction.js';
import business from '../src/commands/assets/business.js';
import pet from '../src/commands/assets/pet.js';
import property from '../src/commands/assets/property.js';
import referral from '../src/commands/assets/referral.js';
import trade from '../src/commands/assets/trade.js';
import { fakeContext, fakeDiscordUser } from './fake-context.js';

const ok = (payload) => {
  const report = inspectPayload(payload);
  expect(report.problems).toEqual([]);
  return report;
};

function commandCtx(user, { locale, prefix, users = {} }) {
  const ctx = fakeContext(user, { locale, prefix, guildId: 'guild-a' });
  ctx.interaction.channelId = 'chan-a';
  ctx.interaction.options = {
    getSubcommand: () => null,
    getString: () => null,
    getInteger: () => null,
    getUser: (name) => users[name] ?? null,
  };
  return ctx;
}

function componentCtx(user, { locale, prefix, action, args = [], values = [], fields = {}, modal = false }) {
  const ctx = fakeContext(user, { locale, prefix, guildId: 'guild-a', values, fields });
  ctx.interaction.isMessageComponent = () => !modal;
  ctx.interaction.isModalSubmit = () => modal;
  ctx.interaction.isFromMessage = () => modal;
  ctx.interaction.fields.getRadioGroup = (id) => fields[id] ?? null;
  ctx.parsed = { prefix, action, owner: user.id, args: args.map(String) };
  return ctx;
}

const last = (ctx) => ctx.sent.at(-1).payload;
const grant = (id, key, qty = 1) => getDb().transaction((tx) => addItem(tx, id, key, qty));

describe.skipIf(!dbAvailable())('asset screens', () => {
  let alice;
  let bob;
  beforeAll(async () => {
    await resetDatabase();
    alice = await createTestUser();
    bob = await createTestUser();
    for (const user of [alice, bob]) {
      await updateUser(null, user.id, { level: 30, createdAt: new Date(Date.now() - 90 * 86_400_000) });
      await getDb().transaction((tx) =>
        post(tx, [{ from: sys('treasury'), to: wallet(user.id), amount: 80_000_000n, type: 'test' }]),
      );
    }
    await grant(alice.id, 'egg_common', 2);
    await grant(alice.id, 'pet_food', 5);
    await grant(alice.id, 'iron_ingot', 40);
    alice = await getUser(alice.id);
    bob = await getUser(bob.id);
  });
  afterAll(async () => closeDb());

  it.each(['en', 'tr'])('pets: empty state, hatched pet, feed and rename (%s)', async (locale) => {
    let ctx = commandCtx(bob, { locale, prefix: 'pet' });
    await pet.run(ctx);
    ok(last(ctx));
    const { useItem } = await import('@mintora/core/items/use.js');
    await useItem({ userId: alice.id, itemKey: 'egg_common', operationId: `egg-${locale}` });
    ctx = commandCtx(alice, { locale, prefix: 'pet' });
    await pet.run(ctx);
    ok(last(ctx));
    ctx = componentCtx(alice, { locale, prefix: 'pet', action: 'feed', args: ['pet_food'] });
    await pet.components.feed(ctx);
    ok(last(ctx));
    const { listPets } = await import('@mintora/core/assets/pets.js');
    const [first] = await listPets(null, alice.id);
    ctx = componentCtx(alice, {
      locale,
      prefix: 'pet',
      action: 'name',
      args: [first.id],
      fields: { name: 'Mochi' },
      modal: true,
    });
    await pet.modals.name(ctx);
    ok(last(ctx));
  });

  it.each(['en', 'tr'])('real estate: overview, market, buy, sell confirmation (%s)', async (locale) => {
    let ctx = commandCtx(alice, { locale, prefix: 'property' });
    await property.run(ctx);
    ok(last(ctx));
    ctx = componentCtx(alice, { locale, prefix: 'property', action: 'market' });
    await property.components.market(ctx);
    ok(last(ctx));
    ctx = componentCtx(alice, { locale, prefix: 'property', action: 'pick', values: ['studio'] });
    await property.components.pick(ctx);
    ok(last(ctx));
    ctx = componentCtx(alice, { locale, prefix: 'property', action: 'buy', args: ['studio'] });
    await property.components.buy(ctx);
    for (const entry of ctx.sent) ok(entry.payload);
    const { ownedProperties } = await import('@mintora/core/assets/properties.js');
    const [owned] = await ownedProperties(null, alice.id);
    ctx = componentCtx(alice, { locale, prefix: 'property', action: 'sell', values: [String(owned.id)] });
    await property.components.sell(ctx);
    ok(last(ctx));
  });

  it.each(['en', 'tr'])('businesses: overview, catalogue, buy and collect (%s)', async (locale) => {
    let ctx = commandCtx(alice, { locale, prefix: 'business' });
    await business.run(ctx);
    ok(last(ctx));
    ctx = componentCtx(alice, { locale, prefix: 'business', action: 'shop' });
    await business.components.shop(ctx);
    ok(last(ctx));
    ctx = componentCtx(alice, { locale, prefix: 'business', action: 'pick', values: ['lemonade'] });
    await business.components.pick(ctx);
    ok(last(ctx));
    if (locale === 'en') {
      ctx = componentCtx(alice, { locale, prefix: 'business', action: 'buy', args: ['lemonade'] });
      await business.components.buy(ctx);
      for (const entry of ctx.sent) ok(entry.payload);
    }
    ctx = commandCtx(alice, { locale, prefix: 'business' });
    await business.run(ctx);
    ok(last(ctx));
  });

  it.each(['en', 'tr'])('auction house: browse, sell modal, list, buy (%s)', async (locale) => {
    let ctx = componentCtx(alice, { locale, prefix: 'auction', action: 'sell' });
    await auction.components.sell(ctx);
    ok(last(ctx));
    ctx = componentCtx(alice, { locale, prefix: 'auction', action: 'sellpick', values: ['iron_ingot'] });
    await auction.components.sellpick(ctx);
    expect(ctx.sent.at(-1).kind).toBe('modal');
    ctx = componentCtx(alice, {
      locale,
      prefix: 'auction',
      action: 'list',
      args: ['iron_ingot'],
      fields: { qty: '5', price: '5k', hours: '24' },
      modal: true,
    });
    await auction.modals.list(ctx);
    for (const entry of ctx.sent) ok(entry.payload);
    ctx = commandCtx(bob, { locale, prefix: 'auction' });
    await auction.run(ctx);
    const board = ok(last(ctx));
    const listingId = JSON.stringify(board.json).match(/"value":"(\d+)"/)?.[1];
    ctx = componentCtx(bob, { locale, prefix: 'auction', action: 'pick', values: [listingId] });
    await auction.components.pick(ctx);
    ok(last(ctx));
    ctx = componentCtx(bob, { locale, prefix: 'auction', action: 'buy', args: [listingId] });
    await auction.components.buy(ctx);
    for (const entry of ctx.sent) ok(entry.payload);
    ctx = componentCtx(alice, { locale, prefix: 'auction', action: 'mine' });
    await auction.components.mine(ctx);
    ok(last(ctx));
  });

  it.each(['en', 'tr'])('trade window: offers, confirmations and completion (%s)', async (locale) => {
    const ctx = commandCtx(alice, { locale, prefix: 'trade', users: { user: fakeDiscordUser(bob) } });
    await trade.run(ctx);
    const window = ok(last(ctx));
    const sessionId = JSON.stringify(window.json).match(/trade:ok:0:([a-z0-9]+)/)?.[1];
    expect(sessionId).toBeTruthy();
    let press = componentCtx(alice, { locale, prefix: 'trade', action: 'item', args: [sessionId] });
    await trade.components.item(press);
    ok(last(press));
    press = componentCtx(alice, {
      locale,
      prefix: 'trade',
      action: 'qty',
      args: [sessionId, 'iron_ingot'],
      fields: { qty: '3' },
      modal: true,
    });
    await trade.modals.qty(press);
    ok(last(press));
    expect(ctx.sent.at(-1).kind).toBe('editReply'); // the window was refreshed
    press = componentCtx(bob, {
      locale,
      prefix: 'trade',
      action: 'coinsq',
      args: [sessionId],
      fields: { amount: '1k' },
      modal: true,
    });
    await trade.modals.coinsq(press);
    for (const actor of [alice, bob]) {
      press = componentCtx(actor, { locale, prefix: 'trade', action: 'ok', args: [sessionId] });
      await trade.components.ok(press);
      ok(last(press));
    }
    expect((await getSession(null, sessionId)).status).toBe('settled');
  });

  it.each(['en', 'tr'])('referral card and code entry (%s)', async (locale) => {
    const fresh = await createTestUser();
    await updateUser(null, fresh.id, { createdAt: new Date() });
    let ctx = commandCtx(await getUser(fresh.id), { locale, prefix: 'referral' });
    await referral.run(ctx);
    ok(last(ctx));
    const code = (await getUser(alice.id)).referralCode;
    ctx = componentCtx(await getUser(fresh.id), {
      locale,
      prefix: 'referral',
      action: 'code',
      fields: { code },
      modal: true,
    });
    await referral.modals.code(ctx);
    for (const entry of ctx.sent) ok(entry.payload);
  });
});
