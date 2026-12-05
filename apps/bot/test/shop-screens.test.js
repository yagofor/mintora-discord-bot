import { addItem } from '@mintora/core/items/index.js';
import { post, sys, wallet } from '@mintora/core/ledger/index.js';
import { maybeOpenBlackMarket, refreshDailyDeals } from '@mintora/core/shop/index.js';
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
import profileCommands from '../src/commands/assets/profile.js';
import shop from '../src/commands/assets/shop.js';
import payMenu from '../src/commands/economy/pay-menu.js';
import inventoryCommands, { CRATE_FRAME_MS } from '../src/commands/work/inventory.js';
import { fakeContext, fakeDiscordUser } from './fake-context.js';

const ok = (payload) => {
  const report = inspectPayload(payload);
  expect(report.problems).toEqual([]);
  return report;
};

function commandCtx(user, { locale, prefix, values = {}, users = {} }) {
  const ctx = fakeContext(user, { locale, prefix, guildId: 'guild-s' });
  ctx.interaction.options = {
    getSubcommand: () => null,
    getString: (name) => values[name] ?? null,
    getInteger: (name) => values[name] ?? null,
    getUser: (name) => users[name] ?? null,
  };
  return ctx;
}

function componentCtx(user, { locale, prefix, action, args = [], values = [], fields = {} }) {
  const ctx = fakeContext(user, { locale, prefix, guildId: 'guild-s', values, fields });
  ctx.interaction.isMessageComponent = () => true;
  ctx.parsed = { prefix, action, owner: user.id, args: args.map(String) };
  return ctx;
}

const last = (ctx) => ctx.sent.at(-1).payload;

describe.skipIf(!dbAvailable())('shop & profile screens', () => {
  let alice;
  let bob;
  beforeAll(async () => {
    CRATE_FRAME_MS.value = 5;
    await resetDatabase();
    alice = await createTestUser();
    bob = await createTestUser();
    for (const user of [alice, bob]) {
      await updateUser(null, user.id, { level: 30, createdAt: new Date(Date.now() - 90 * 86_400_000) });
      await getDb().transaction((tx) =>
        post(tx, [{ from: sys('treasury'), to: wallet(user.id), amount: 20_000_000n, type: 'test' }]),
      );
    }
    await refreshDailyDeals();
    await maybeOpenBlackMarket({ force: true });
    alice = await getUser(alice.id);
    bob = await getUser(bob.id);
  });
  afterAll(async () => closeDb());

  it.each(['en', 'tr'])('shop home, categories, item and receipt (%s)', async (locale) => {
    let ctx = commandCtx(alice, { locale, prefix: 'shop' });
    await shop.run(ctx);
    const home = ok(last(ctx));
    expect(JSON.stringify(home.json)).toContain('shop:deal:');
    for (const category of ['food', 'consumable', 'upgrade', 'vehicle', 'crate', 'cosmetic', 'collectible']) {
      ctx = componentCtx(alice, { locale, prefix: 'shop', action: 'cat', values: [category] });
      await shop.components.cat(ctx);
      ok(last(ctx));
    }
    ctx = componentCtx(alice, { locale, prefix: 'shop', action: 'pick', values: ['crate_common'] });
    await shop.components.pick(ctx);
    ok(last(ctx));
    ctx = componentCtx(alice, { locale, prefix: 'shop', action: 'buy', args: ['crate_common', 2, 0] });
    await shop.components.buy(ctx);
    const receipt = ok(last(ctx));
    expect(JSON.stringify(receipt.json)).toContain('shop:use:');
    ctx = componentCtx(alice, { locale, prefix: 'shop', action: 'use', args: ['crate_common'] });
    await shop.components.use(ctx);
    expect(ctx.sent.length).toBe(2); // opening frame, then the loot
    for (const entry of ctx.sent) ok(entry.payload);
  });

  it.each(['en', 'tr'])('deals and the black market (%s)', async (locale) => {
    let ctx = componentCtx(bob, { locale, prefix: 'shop', action: 'black' });
    await shop.components.black(ctx);
    const black = ok(last(ctx));
    const dealId = JSON.stringify(black.json).match(/shop:deal:\d+:(\d+)/)?.[1];
    expect(dealId).toBeTruthy();
    ctx = componentCtx(bob, { locale, prefix: 'shop', action: 'deal', args: [dealId] });
    await shop.components.deal(ctx);
    ok(last(ctx));
  });

  it.each(['en', 'tr'])('profile card, customization and context menus (%s)', async (locale) => {
    await getDb().transaction(async (tx) => {
      await addItem(tx, alice.id, 'bg_neon', 1).catch(() => {});
      await addItem(tx, alice.id, 'statue_mint', 1);
    });
    let ctx = commandCtx(alice, { locale, prefix: 'profile' });
    const [profile, viewProfile] = profileCommands;
    await profile.run(ctx);
    const card = ok(last(ctx));
    expect(last(ctx).files).toHaveLength(1);
    expect(JSON.stringify(card.json)).toContain('profile:edit:');
    ctx = componentCtx(alice, { locale, prefix: 'profile', action: 'edit' });
    await profile.components.edit(ctx);
    ok(last(ctx));
    ctx = componentCtx(alice, { locale, prefix: 'profile', action: 'bg', values: ['neon'] });
    await profile.components.bg(ctx);
    ok(last(ctx));
    ctx = componentCtx(alice, { locale, prefix: 'profile', action: 'badges', values: ['statue'] });
    await profile.components.badges(ctx);
    ok(last(ctx));
    ctx = commandCtx(bob, { locale, prefix: 'profilemenu' });
    ctx.interaction.targetUser = fakeDiscordUser(alice);
    await viewProfile.run(ctx);
    ok(last(ctx));

    ctx = commandCtx(alice, { locale, prefix: 'paymenu' });
    ctx.interaction.targetUser = fakeDiscordUser(bob);
    await payMenu.run(ctx);
    expect(ctx.sent.at(-1).kind).toBe('modal');
    const submit = componentCtx(alice, {
      locale,
      prefix: 'paymenu',
      action: 'amount',
      args: [bob.id],
      fields: { amount: '1k', note: 'thanks' },
    });
    submit.interaction.isMessageComponent = () => false;
    submit.interaction.isModalSubmit = () => true;
    submit.client.users = { fetch: async () => fakeDiscordUser(bob) };
    await payMenu.modals.amount(submit);
    const confirm = ok(last(submit));
    expect(JSON.stringify(confirm.json)).toContain('pay:ok:');
  });

  it('/use plays the crate animation', async () => {
    await getDb().transaction((tx) => addItem(tx, bob.id, 'crate_rare', 1));
    const use = inventoryCommands.find((command) => command.name === 'use');
    const ctx = commandCtx(bob, { locale: 'en', prefix: 'use', values: { item: 'crate_rare' } });
    await use.run(ctx);
    expect(ctx.sent.map((entry) => entry.kind)).toEqual(['reply', 'editReply']);
    for (const entry of ctx.sent) ok(entry.payload);
  });
});
