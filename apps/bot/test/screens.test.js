import { claimDaily } from '@mintora/core/economy/rewards.js';
import { mint, monetaryTick } from '@mintora/core/monetary/index.js';
import { updateUser } from '@mintora/core/users/index.js';
import { inspectPayload } from '@mintora/discord-ui';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, createTestUser, dbAvailable, resetDatabase } from '../../../packages/core/test/helpers.js';
import { balanceView } from '../src/commands/economy/balance.js';
import { bankView } from '../src/commands/economy/bank.js';
import { dailyResultView, rewardsView } from '../src/commands/economy/daily.js';
import { CONCEPTS, conceptView, historyView, overviewView } from '../src/commands/economy/economy.js';
import { newsView } from '../src/commands/economy/news.js';
import { confirmView } from '../src/commands/economy/pay.js';
import { HELP_TOPICS, helpHome, helpTopic } from '../src/commands/general/help.js';
import { settingsView } from '../src/commands/general/settings.js';
import { startView } from '../src/commands/general/start.js';
import { fakeContext, fakeDiscordUser } from './fake-context.js';

const expectValid = (payload) => {
  const report = inspectPayload(payload);
  expect(report.problems).toEqual([]);
  return report;
};

describe.skipIf(!dbAvailable())('screens render valid Components V2 payloads', () => {
  let user;
  beforeAll(async () => {
    await resetDatabase();
    user = await createTestUser();
    await updateUser(null, user.id, { level: 10, createdAt: new Date(Date.now() - 40 * 86_400_000) });
  });
  afterAll(async () => closeDb());

  it.each(['en', 'tr'])('economy screens (%s)', async (locale) => {
    const ctx = fakeContext(user, { locale, prefix: 'balance' });
    expectValid(await balanceView(ctx, fakeDiscordUser(user)));
    expectValid(await bankView(fakeContext(user, { locale, prefix: 'bank' })));
    expectValid(await rewardsView(fakeContext(user, { locale, prefix: 'rewards' })));
    const other = await createTestUser();
    const payCtx = fakeContext(user, { locale, prefix: 'pay' });
    expectValid(await confirmView(payCtx, fakeDiscordUser(other), 1000n, 'thanks!'));
  });

  it('daily result screen', async () => {
    const fresh = await createTestUser();
    const result = await claimDaily({ userId: fresh.id, operationId: `daily-${fresh.id}` });
    const report = expectValid(dailyResultView(fakeContext(fresh, { prefix: 'daily' }), result));
    expect(JSON.stringify(report.json)).toContain('rewards:open');
  });

  it.each(['en', 'tr'])('help pages (%s)', (locale) => {
    const ctx = fakeContext(user, { locale, prefix: 'help' });
    expectValid(helpHome(ctx));
    for (const key of Object.keys(HELP_TOPICS)) {
      const report = expectValid(helpTopic(ctx, key));
      expect(JSON.stringify(report.json)).not.toContain(`help:topics`);
    }
  });

  it.each(['en', 'tr'])('central bank report, printing log and news (%s)', async (locale) => {
    await monetaryTick();
    await mint({ amount: 100_000_000n, reason: 'screen test', actorId: 'owner' });
    await monetaryTick({ now: new Date(Date.now() + 3_600_000) });
    const ctx = fakeContext(user, { locale, prefix: 'economy' });
    const overview = await overviewView(ctx);
    expect(overview.files.length).toBe(1);
    expectValid(overview);
    expectValid(await historyView(ctx));
    for (const key of CONCEPTS) expectValid(conceptView(ctx, key));
    const news = await newsView(fakeContext(user, { locale, prefix: 'news' }));
    const report = expectValid(news);
    // raw i18n keys would show up as "news:…" inside text (custom ids legitimately start with "news:")
    expect(JSON.stringify(report.json)).not.toMatch(/"content":"[^"]*\bnews[:.][a-z_]+/);
  });

  it.each(['en', 'tr'])('settings tabs and tutorial (%s)', async (locale) => {
    const ctx = fakeContext(user, { locale, prefix: 'settings' });
    const general = expectValid(await settingsView(ctx));
    expect(JSON.stringify(general.json)).not.toMatch(/"content":"[^"]*\bsettings[:.][a-z_]+/);
    const notifs = expectValid(await settingsView(ctx, 'notifications'));
    expect(JSON.stringify(notifs.json)).not.toMatch(/"content":"[^"]*\bsettings[:.][a-z_]+/);
    expectValid(await startView(fakeContext(user, { locale, prefix: 'start' })));
  });
});
