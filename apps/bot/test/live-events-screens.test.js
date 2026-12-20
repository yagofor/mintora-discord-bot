import { resetEnvCache } from '@mintora/config';
import { post, sys, wallet } from '@mintora/core/ledger/index.js';
import { createNews } from '@mintora/core/news/index.js';
import { saveSupportLayout } from '@mintora/core/support/config.js';
import { createGiveaway, endGiveaway, toggleEntry } from '@mintora/core/support/giveaways.js';
import { endLiveEvent, startLiveEvent } from '@mintora/core/support/live-events.js';
import { updateUser } from '@mintora/core/users/index.js';
import { formatter, giveawayView, inspectPayload, liveEventView, seasonEndCard } from '@mintora/discord-ui';
import { translator } from '@mintora/i18n';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  closeDb,
  createTestUser,
  dbAvailable,
  getDb,
  resetDatabase,
} from '../../../packages/core/test/helpers.js';
import { announceToGuilds } from '../../worker/src/jobs/announce.js';
import {
  postChangelog,
  postLiveLeaderboard,
  postNews,
  runGiveaways,
  runLiveEvents,
  updateStatChannels,
  updateStatusPanel,
} from '../../worker/src/jobs/support.js';
import giveawayComponents from '../src/components/giveaway.js';
import liveComponents from '../src/components/liveevent.js';
import { fakeContext } from './fake-context.js';

const TYPES = ['trivia', 'math', 'chest', 'boss', 'prediction', 'auction', 'wordhunt', 'effect'];
const ok = (payload) => {
  const report = inspectPayload(payload);
  expect(report.problems).toEqual([]);
  expect(JSON.stringify(report.json)).not.toMatch(/"(events|support)\.[a-z_]+/);
  return report;
};

function componentCtx(user, { prefix, action, args = [], fields = {}, modal = false }) {
  const ctx = fakeContext(user, { locale: 'en', prefix, guildId: 'support-guild', fields });
  ctx.interaction.isMessageComponent = () => !modal;
  ctx.interaction.isModalSubmit = () => modal;
  ctx.interaction.isFromMessage = () => modal;
  ctx.interaction.createdTimestamp = Date.now();
  ctx.parsed = { prefix, action, owner: user.id, args: args.map(String) };
  return ctx;
}

/** Fake REST client recording every post / edit. */
function fakeApi() {
  let next = 1;
  const calls = [];
  return {
    calls,
    enabled: true,
    send: async (channelId, payload) => {
      calls.push(['send', channelId, payload]);
      return { id: `m${next++}`, channel_id: channelId };
    },
    edit: async (channelId, messageId, payload) => {
      calls.push(['edit', channelId, messageId, payload]);
      return { id: messageId };
    },
    rest: { patch: async (route, body) => calls.push(['patch', route, body]), get: async () => [] },
  };
}

describe.skipIf(!dbAvailable())('giveaway and live event screens', () => {
  let user;
  beforeAll(async () => {
    process.env.SUPPORT_GUILD_ID = 'support-guild';
    resetEnvCache();
    await resetDatabase();
    user = await createTestUser();
    await updateUser(null, user.id, { level: 20 });
    await getDb().transaction((tx) =>
      post(tx, [{ from: sys('treasury'), to: wallet(user.id), amount: 5_000_000n, type: 'test' }]),
    );
    await saveSupportLayout({
      channels: {
        giveaways: 'ch-g',
        events: 'ch-e',
        news: 'ch-n',
        leaderboard: 'ch-l',
        status: 'ch-s',
        changelog: 'ch-c',
        stat_players: 'v1',
        stat_servers: 'v2',
        stat_cpi: 'v3',
      },
      roles: { ping_events: 'r-e', ping_giveaways: 'r-g' },
    });
  });
  afterAll(async () => {
    delete process.env.SUPPORT_GUILD_ID;
    resetEnvCache();
    await closeDb();
  });

  it.each(['en', 'tr'])('every event type renders running and ended (%s)', async (locale) => {
    const i18n = { t: translator(locale), f: formatter(locale) };
    for (const type of TYPES) {
      const event = await startLiveEvent({ type, guildId: `g-${locale}-${type}`, channelId: 'c', locale });
      ok(liveEventView(i18n, event, { ping: 'r-e' }));
      const { event: ended } = await endLiveEvent({ eventId: event.id });
      ok(liveEventView(i18n, ended));
    }
    const giveaway = await createGiveaway({
      guildId: 'g',
      channelId: 'c',
      title: 'Daily',
      prize: { coins: 5_000, item: 'crate_rare' },
      winners: 2,
      durationMs: 60_000,
      requirements: { minLevel: 3, minAccountDays: 7 },
    });
    ok(giveawayView(i18n, giveaway, { ping: 'r-g' }));
    await toggleEntry({ giveawayId: giveaway.id, userId: user.id });
    ok(giveawayView(i18n, (await endGiveaway({ giveawayId: giveaway.id })).giveaway));
  });

  it('buttons: join a giveaway, answer, open, hit, vote and bid', async () => {
    const giveaway = await createGiveaway({
      guildId: 'g',
      channelId: 'c',
      title: 'Join me',
      prize: { coins: 1_000 },
      durationMs: 60_000,
    });
    let ctx = componentCtx(user, { prefix: 'giveaway', action: 'join', args: [giveaway.id] });
    await giveawayComponents.components.join(ctx);
    expect(ctx.sent.map((entry) => entry.kind)).toEqual(['update', 'followUp']);
    for (const entry of ctx.sent) ok(entry.payload);

    const trivia = await startLiveEvent({ type: 'trivia', guildId: 'g-btn-1', channelId: 'c' });
    ctx = componentCtx(user, {
      prefix: 'liveevent',
      action: 'answer',
      args: [trivia.id, trivia.state.order.indexOf(trivia.state.correct)],
    });
    await liveComponents.components.answer(ctx);
    for (const entry of ctx.sent) ok(entry.payload);

    const math = await startLiveEvent({ type: 'math', guildId: 'g-btn-2', channelId: 'c' });
    ctx = componentCtx(user, { prefix: 'liveevent', action: 'ask', args: [math.id] });
    await liveComponents.components.ask(ctx);
    expect(ctx.sent.at(-1).kind).toBe('modal');
    ctx = componentCtx(user, {
      prefix: 'liveevent',
      action: 'answerm',
      args: [math.id],
      fields: { answer: String(math.state.answer) },
      modal: true,
    });
    await liveComponents.modals.answerm(ctx);
    for (const entry of ctx.sent) ok(entry.payload);

    const chest = await startLiveEvent({ type: 'chest', guildId: 'g-btn-3', channelId: 'c' });
    ctx = componentCtx(user, { prefix: 'liveevent', action: 'open', args: [chest.id] });
    await liveComponents.components.open(ctx);
    for (const entry of ctx.sent) ok(entry.payload);

    const boss = await startLiveEvent({ type: 'boss', guildId: 'g-btn-4', channelId: 'c' });
    ctx = componentCtx(user, { prefix: 'liveevent', action: 'hit', args: [boss.id] });
    await liveComponents.components.hit(ctx);
    for (const entry of ctx.sent) ok(entry.payload);

    const prediction = await startLiveEvent({ type: 'prediction', guildId: 'g-btn-5', channelId: 'c' });
    ctx = componentCtx(user, { prefix: 'liveevent', action: 'vote', args: [prediction.id, 'up'] });
    await liveComponents.components.vote(ctx);
    for (const entry of ctx.sent) ok(entry.payload);

    const auction = await startLiveEvent({ type: 'auction', guildId: 'g-btn-6', channelId: 'c' });
    ctx = componentCtx(user, {
      prefix: 'liveevent',
      action: 'bidm',
      args: [auction.id],
      fields: { amount: String(auction.state.startBid) },
      modal: true,
    });
    await liveComponents.modals.bidm(ctx);
    for (const entry of ctx.sent) ok(entry.payload);
    await endLiveEvent({ eventId: auction.id });
  });

  it('worker: automatic giveaways and events are posted, due ones are closed', async () => {
    const { __setSettingsForTests } = await import('@mintora/core/settings/index.js');
    const { setting } = await import('@mintora/core/settings/index.js');
    __setSettingsForTests({
      support: { ...setting('support'), activeHours: [0, 24], eventIntervalMinutes: [1, 1] },
    });
    const api = fakeApi();
    const giveaways = await runGiveaways({ api, now: new Date() });
    expect(giveaways.started).toBeGreaterThanOrEqual(0);
    await runLiveEvents({ api }); // schedules the first event
    const { worldState } = await import('@mintora/db');
    const { eq } = await import('drizzle-orm');
    await getDb()
      .update(worldState)
      .set({ value: { at: new Date(Date.now() - 1_000).toISOString() } })
      .where(eq(worldState.key, 'support:next_event'));
    const events = await runLiveEvents({ api, now: new Date() });
    expect(typeof events.started).toBe('string');
    const sends = api.calls.filter((call) => call[0] === 'send');
    expect(sends.length).toBeGreaterThanOrEqual(1);
    for (const [, , payload] of sends) ok(payload);
    const later = await runLiveEvents({ api, now: new Date(Date.now() + 2 * 3_600_000) });
    expect(later.ended).toBeGreaterThanOrEqual(1);
  });

  it('worker: live channels (news, leaderboard, status, stats, changelog)', async () => {
    const api = fakeApi();
    await createNews(null, { kind: 'record', headlineKey: 'news:jackpot', params: { amount: '123456' } });
    expect((await postNews({ api })).posted).toBe(1);
    expect((await postNews({ api })).posted).toBe(0);
    await postLiveLeaderboard({ api });
    await postLiveLeaderboard({ api }); // second run edits the stored message
    expect(api.calls.filter((call) => call[0] === 'edit').length).toBeGreaterThanOrEqual(1);
    await updateStatusPanel({ api });
    expect((await updateStatChannels({ api })).renamed).toBe(3);
    expect((await postChangelog({ api })).posted).toBe(true);
    expect((await postChangelog({ api })).posted).toBe(false);
    for (const call of api.calls.filter((entry) => entry[0] === 'send' || entry[0] === 'edit'))
      ok(call.at(-1));
  });

  it('worker: concurrent postNews calls never double-post and one send error does not stop the rest', async () => {
    const api = fakeApi();
    await createNews(null, { kind: 'record', headlineKey: 'news:jackpot', params: { amount: '50000' } });
    const [a, b] = await Promise.all([postNews({ api }), postNews({ api })]);
    expect(a.posted + b.posted).toBe(1);
    expect(api.calls.filter((call) => call[0] === 'send')).toHaveLength(1);

    await createNews(null, { kind: 'record', headlineKey: 'news:jackpot', params: { amount: '10000' } });
    await createNews(null, { kind: 'record', headlineKey: 'news:jackpot', params: { amount: '20000' } });
    let attempt = 0;
    const partialApi = fakeApi();
    const realSend = partialApi.send;
    partialApi.send = async (channelId, payload) => {
      attempt++;
      if (attempt === 1) throw new Error('discord 500');
      return realSend(channelId, payload);
    };
    expect((await postNews({ api: partialApi })).posted).toBe(1);
    expect(partialApi.calls.filter((call) => call[0] === 'send')).toHaveLength(1);
    expect((await postNews({ api: partialApi })).posted).toBe(0);
  });

  it('worker: a network error while editing a panel never posts a duplicate', async () => {
    const api = fakeApi();
    await postLiveLeaderboard({ api }); // a stored message exists from now on
    const flaky = {
      ...api,
      edit: async () => {
        throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
      },
    };
    const sendsBefore = api.calls.filter((call) => call[0] === 'send').length;
    await expect(postLiveLeaderboard({ api: flaky })).rejects.toThrow('ECONNRESET');
    expect(api.calls.filter((call) => call[0] === 'send').length).toBe(sendsBefore);
    // the message really is gone → a new one is posted
    const gone = {
      ...api,
      edit: async () => {
        throw Object.assign(new Error('Unknown Message'), { code: 10008 });
      },
    };
    await postLiveLeaderboard({ api: gone });
    expect(api.calls.filter((call) => call[0] === 'send').length).toBe(sendsBefore + 1);
  });

  it('worker: season results and updates go to each server announcement channel', async () => {
    const { updateGuildConfig, getGuildConfig } = await import('@mintora/core/guilds/index.js');
    await updateGuildConfig('g-ann-tr', { announceChannelId: 'c-tr', locale: 'tr', active: true });
    await updateGuildConfig('g-ann-gone', { announceChannelId: 'c-gone', active: true });
    await updateGuildConfig('g-ann-off', { announceChannelId: 'c-off', active: false });
    const api = fakeApi();
    const send = api.send;
    api.send = async (channelId, payload) => {
      if (channelId === 'c-gone') throw Object.assign(new Error('Unknown Channel'), { code: 10003 });
      return send(channelId, payload);
    };
    const winner = await createTestUser();
    const stats = await announceToGuilds(
      (i18n) =>
        seasonEndCard(i18n, {
          season: 3,
          next: 4,
          winners: [{ rank: 1, userId: winner.id, xp: 12_000, coins: '100000' }],
        }),
      { api, pauseMs: 0 },
    );
    expect(stats).toMatchObject({ sent: 1, failed: 1, cleared: 1 });
    const [, channelId, payload] = api.calls.find((call) => call[0] === 'send');
    expect(channelId).toBe('c-tr');
    const report = ok(payload);
    expect(JSON.stringify(report.json)).toContain('sezon');
    expect((await getGuildConfig('g-ann-gone', getDb())).announceChannelId).toBeNull();
  });
});
