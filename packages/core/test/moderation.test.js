import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { banUser, createAppeal, decideAppeal, getActiveBan, unbanUser } from '../src/moderation/bans.js';
import { clearSentNotifications, sentNotifications } from '../src/ports/notifier.js';
import { closeDb, createTestUser, dbAvailable, resetDatabase } from './helpers.js';

describe.skipIf(!dbAvailable())('bans', () => {
  beforeEach(async () => {
    await resetDatabase({ content: false });
    clearSentNotifications();
  });
  afterAll(async () => closeDb());

  it('bans with a reason, sends a DM notification and can be lifted', async () => {
    const target = await createTestUser();
    const moderator = await createTestUser();
    const ban = await banUser({
      userId: target.id,
      reason: 'Exploiting a bug',
      durationMs: 3_600_000,
      moderatorId: moderator.id,
    });
    expect(ban.id).toBeGreaterThan(0);
    expect((await getActiveBan(target.id)).reason).toBe('Exploiting a bug');
    const dm = sentNotifications().find((entry) => entry.type === 'ban');
    expect(dm.data.userId).toBe(target.id);
    expect(dm.data.ban.reason).toBe('Exploiting a bug');
    await unbanUser({ userId: target.id, moderatorId: moderator.id, reason: 'mistake' });
    expect(await getActiveBan(target.id)).toBeNull();
    expect(sentNotifications().some((entry) => entry.type === 'unban')).toBe(true);
  });

  it('rejects short reasons and self bans', async () => {
    const user = await createTestUser();
    await expect(banUser({ userId: user.id, reason: 'x', moderatorId: '1' })).rejects.toThrow();
    await expect(
      banUser({ userId: user.id, reason: 'valid reason', moderatorId: user.id }),
    ).rejects.toThrow();
  });

  it('appeal flow lifts the ban when accepted', async () => {
    const target = await createTestUser();
    const moderator = await createTestUser();
    const ban = await banUser({ userId: target.id, reason: 'Spamming commands', moderatorId: moderator.id });
    const appeal = await createAppeal({
      userId: target.id,
      banId: ban.id,
      text: 'I was testing the bot with a friend, sorry about that.',
    });
    await expect(
      createAppeal({ userId: target.id, banId: ban.id, text: 'Second appeal should be rejected!!' }),
    ).rejects.toThrow();
    await decideAppeal({ appealId: appeal.id, accept: true, moderatorId: moderator.id });
    expect(await getActiveBan(target.id)).toBeNull();
    expect(sentNotifications().some((entry) => entry.type === 'appeal_result' && entry.data.accepted)).toBe(
      true,
    );
  });
});
