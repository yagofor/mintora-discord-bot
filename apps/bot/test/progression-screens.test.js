import { flushGuildUsers, trackGuildUser } from '@mintora/core/guilds/index.js';
import { post, sys, wallet } from '@mintora/core/ledger/index.js';
import { addXp } from '@mintora/core/progression/levels.js';
import { ensureQuests } from '@mintora/core/progression/quests.js';
import { seasonStatus } from '@mintora/core/progression/season.js';
import { incStat } from '@mintora/core/progression/stats.js';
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
import achievements from '../src/commands/progress/achievements.js';
import leaderboard from '../src/commands/progress/leaderboard.js';
import level from '../src/commands/progress/level.js';
import quests from '../src/commands/progress/quests.js';
import season from '../src/commands/progress/season.js';
import { afterInteraction } from '../src/lib/progression-hooks.js';
import { fakeContext, fakeDiscordUser } from './fake-context.js';

const ok = (payload) => {
  const report = inspectPayload(payload);
  expect(report.problems).toEqual([]);
  expect(JSON.stringify(report.json)).not.toMatch(/(progress|common):[a-z_]+\./);
  return report;
};

function commandCtx(user, { locale, prefix, values = {}, users = {}, guildId = 'guild-p' }) {
  const ctx = fakeContext(user, { locale, prefix, guildId });
  ctx.interaction.options = {
    getSubcommand: () => null,
    getSubcommandGroup: () => null,
    getString: (name) => values[name] ?? null,
    getInteger: (name) => values[name] ?? null,
    getNumber: (name) => values[name] ?? null,
    getBoolean: (name) => values[name] ?? null,
    getUser: (name) => users[name] ?? null,
  };
  ctx.interaction.deferReply = async () => {
    ctx.interaction.deferred = true;
  };
  return ctx;
}

function componentCtx(user, { locale, prefix, action, args = [], values = [] }) {
  const ctx = fakeContext(user, { locale, prefix, guildId: 'guild-p', values });
  ctx.interaction.isMessageComponent = () => true;
  ctx.parsed = { prefix, action, owner: user.id, args: args.map(String) };
  return ctx;
}

const last = (ctx) => ctx.sent.at(-1).payload;

describe.skipIf(!dbAvailable())('progression screens', () => {
  let alice;
  let bob;
  let veteran;
  beforeAll(async () => {
    await resetDatabase();
    alice = await createTestUser();
    bob = await createTestUser();
    veteran = await createTestUser();
    for (const [user, levelValue] of [
      [alice, 25],
      [bob, 12],
      [veteran, 100],
    ]) {
      await updateUser(null, user.id, {
        level: levelValue,
        createdAt: new Date(Date.now() - 60 * 86_400_000),
        netWorth: BigInt(levelValue * 1_000),
      });
      await getDb().transaction((tx) =>
        post(tx, [{ from: sys('treasury'), to: wallet(user.id), amount: 1_000_000n, type: 'test' }]),
      );
      trackGuildUser('guild-p', user.id);
    }
    await flushGuildUsers();
    await seasonStatus(alice.id);
    await addXp(null, alice.id, 3_500, { source: 'test' });
    await incStat(null, alice.id, 'shifts', 120);
    alice = await getUser(alice.id);
    bob = await getUser(bob.id);
    veteran = await getUser(veteran.id);
  });
  afterAll(async () => closeDb());

  it.each(['en', 'tr'])('level card, roadmap and prestige (%s)', async (locale) => {
    let ctx = commandCtx(alice, { locale, prefix: 'level' });
    await level.run(ctx);
    ok(last(ctx));
    ctx = commandCtx(alice, { locale, prefix: 'level', users: { user: fakeDiscordUser(bob) } });
    await level.run(ctx);
    ok(last(ctx));
    ctx = componentCtx(alice, { locale, prefix: 'level', action: 'roadmap' });
    await level.components.roadmap(ctx);
    ok(last(ctx));
    ctx = componentCtx(veteran, { locale, prefix: 'level', action: 'prestige' });
    await level.components.prestige(ctx);
    ok(last(ctx));
  });

  it('prestige resets the level and keeps the bonus', async () => {
    const ctx = componentCtx(veteran, { locale: 'en', prefix: 'level', action: 'prestigeok' });
    await level.components.prestigeok(ctx);
    ok(last(ctx));
    const after = await getUser(veteran.id);
    expect(after.level).toBe(1);
    expect(after.prestige).toBe(1);
  });

  it.each(['en', 'tr'])('quests: board, claim and reroll (%s)', async (locale) => {
    const user = await createTestUser();
    await updateUser(null, user.id, { level: 30, createdAt: new Date(Date.now() - 60 * 86_400_000) });
    const list = await ensureQuests(user.id);
    let ctx = commandCtx(user, { locale, prefix: 'quests' });
    await quests.run(ctx);
    const report = ok(last(ctx));
    expect(JSON.stringify(report.json)).toContain('quests:reroll:');
    const daily = list.find((quest) => quest.period === 'daily');
    ctx = componentCtx(user, { locale, prefix: 'quests', action: 'reroll', values: [String(daily.id)] });
    await quests.components.reroll(ctx);
    ok(last(ctx));
    const weekly = list.find((quest) => quest.period === 'weekly');
    const { getQuest } = await import('@mintora/core/content/quests.js');
    await incStat(null, user.id, getQuest(weekly.questKey).stat, weekly.target);
    ctx = componentCtx(user, { locale, prefix: 'quests', action: 'claim' });
    await quests.components.claim(ctx);
    for (const entry of ctx.sent) ok(entry.payload);
  });

  it.each(['en', 'tr'])('achievements tabs (%s)', async (locale) => {
    for (const category of ['career', 'finance', 'casino', 'crime', 'progress']) {
      const ctx = componentCtx(alice, { locale, prefix: 'achievements', action: 'cat', args: [category] });
      await achievements.components.cat(ctx);
      const report = ok(last(ctx));
      expect(report.textLength).toBeLessThanOrEqual(4000);
    }
  });

  it.each(['en', 'tr'])('season: overview, tiers, top, premium and claim (%s)', async (locale) => {
    let ctx = commandCtx(alice, { locale, prefix: 'season' });
    await season.run(ctx);
    ok(last(ctx));
    for (const page of [1, 3, 5]) {
      ctx = componentCtx(alice, { locale, prefix: 'season', action: 'tiers', args: [page] });
      await season.components.tiers(ctx);
      ok(last(ctx));
    }
    ctx = componentCtx(alice, { locale, prefix: 'season', action: 'top' });
    await season.components.top(ctx);
    ok(last(ctx));
    ctx = componentCtx(alice, { locale, prefix: 'season', action: 'premium' });
    await season.components.premium(ctx);
    ok(last(ctx));
    if (locale === 'en') {
      ctx = componentCtx(alice, { locale, prefix: 'season', action: 'premiumok' });
      await season.components.premiumok(ctx);
      for (const entry of ctx.sent) ok(entry.payload);
      ctx = componentCtx(alice, { locale, prefix: 'season', action: 'claim' });
      await season.components.claim(ctx);
      for (const entry of ctx.sent) ok(entry.payload);
    }
  });

  it.each(['en', 'tr'])('leaderboards: every board, both scopes, paging (%s)', async (locale) => {
    const { BOARDS } = await import('@mintora/core/leaderboards/index.js');
    for (const board of BOARDS) {
      for (const scope of ['server', 'global']) {
        const ctx = commandCtx(alice, { locale, prefix: 'leaderboard', values: { board, scope } });
        await leaderboard.run(ctx);
        ok(last(ctx));
      }
    }
    const ctx = componentCtx(alice, {
      locale,
      prefix: 'leaderboard',
      action: 'page',
      args: ['networth', 'global', 2, 'n'],
    });
    await leaderboard.components.page(ctx);
    ok(last(ctx));
  });

  it('progress hook pays achievements, reports quests and sends one notice', async () => {
    const user = await createTestUser();
    await updateUser(null, user.id, { level: 30, createdAt: new Date(Date.now() - 60 * 86_400_000) });
    const before = await getUser(user.id);
    const ctx = fakeContext(before, { locale: 'en', prefix: 'work' });
    ctx.startedAt = Date.now() - 1_000;
    const list = await ensureQuests(user.id);
    const quest = list.find((entry) => entry.period === 'daily');
    const { getQuest } = await import('@mintora/core/content/quests.js');
    await incStat(null, user.id, getQuest(quest.questKey).stat, quest.target);
    await incStat(null, user.id, 'shifts', 15); // worker tier I
    await addXp(null, user.id, 5_000, { source: 'test' }); // level up
    await afterInteraction(ctx, { module: 'work' }, { command: true });
    const notices = ctx.sent.filter((entry) => entry.kind === 'followUp');
    expect(notices).toHaveLength(1);
    const report = ok(notices[0].payload);
    const text = JSON.stringify(report.json);
    expect(text).toContain('Achievement unlocked');
    expect(text).toContain('Quest complete');
    expect(text).toContain('quests:claim:');
    expect(notices[0].payload.files).toHaveLength(1);
    // nothing new → no second notice
    const quiet = fakeContext(await getUser(user.id), { locale: 'en', prefix: 'work' });
    await afterInteraction(quiet, { module: 'work' }, { command: false });
    expect(quiet.sent).toHaveLength(0);
  });
});
