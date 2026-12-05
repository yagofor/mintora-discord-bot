import { updateUser } from '@mintora/core/users/index.js';
import { inspectPayload, renderNotification } from '@mintora/discord-ui';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, createTestUser, dbAvailable, resetDatabase } from '../../../packages/core/test/helpers.js';
import { crimeHub, heistView, robResult } from '../src/commands/crime/crime.js';
import { depositsView, insuranceView, loanView } from '../src/commands/economy/loan.js';
import { fakeContext } from './fake-context.js';

const ok = (payload) => {
  const report = inspectPayload(payload);
  expect(report.problems).toEqual([]);
  expect(JSON.stringify(report.json)).not.toMatch(/(bank|crime):[a-z_]+\./);
  return report;
};

describe.skipIf(!dbAvailable())('finance & crime screens', () => {
  let user;
  beforeAll(async () => {
    await resetDatabase();
    user = await createTestUser();
    await updateUser(null, user.id, { level: 40, createdAt: new Date(Date.now() - 60 * 86_400_000) });
  });
  afterAll(async () => closeDb());

  it.each(['en', 'tr'])('loan, deposits, insurance, underworld (%s)', async (locale) => {
    const ctx = fakeContext(user, { locale, prefix: 'x' });
    ok(await loanView(ctx));
    ok(await loanView(ctx, { offerTerm: 14, offerShare: 1 }));
    ok(await depositsView(ctx));
    ok(await insuranceView(ctx));
    ok(await crimeHub(ctx));
    ok(
      robResult(ctx, {
        target: { id: '2' },
        success: true,
        stolen: 1200n,
        fine: 0n,
        insured: 300n,
        padlock: false,
      }),
    );
    ok(
      robResult(ctx, {
        target: { id: '2' },
        success: false,
        stolen: 0n,
        fine: 500n,
        insured: 0n,
        padlock: true,
        jailedUntil: new Date(),
      }),
    );
    ok(
      heistView(ctx, {
        id: 'h1',
        userId: user.id,
        status: 'active',
        state: { crew: [{ userId: user.id, role: 'hacker' }], startsAt: Date.now() + 60_000 },
      }),
    );
    ok(
      heistView(
        ctx,
        {
          id: 'h1',
          userId: user.id,
          status: 'settled',
          state: { crew: [{ userId: user.id, role: 'hacker' }], success: true, loot: '9000', share: '3000' },
        },
        { ended: true },
      ),
    );
  });

  it.each(['en', 'tr'])('banking & crime notifications (%s)', (locale) => {
    for (const [type, data] of [
      ['loan_overdue', { loan: { outstanding: '5000' }, graceDays: 3 }],
      ['loan_default', { seized: '4000', writtenOff: '0' }],
      ['deposit_matured', { principal: '10000', interest: '450' }],
      ['robbed', { robberId: '9', success: true, stolen: '1200', insured: '600', fine: '0' }],
      ['robbed', { robberId: '9', success: false, padlock: true, stolen: '0', insured: '0', fine: '300' }],
    ]) {
      ok(renderNotification(type, { ...data, locale }));
    }
  });
});
