import { tickets } from '@mintora/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { LEVEL_ROLES } from '../src/content/support.js';
import { auditLedger, getBalance, getUserBalances, sys } from '../src/ledger/index.js';
import { assertCanVerify, claimJoinBonus } from '../src/support/members.js';
import { desiredRoleKeys, levelRoleKey, roleChanges } from '../src/support/rolesync.js';
import {
  assertCanOpen,
  claimTicket,
  closeTicket,
  idleTickets,
  MAX_OPEN_TICKETS,
  openTicket,
  rateTicket,
} from '../src/support/tickets.js';
import { getUser, updateUser } from '../src/users/index.js';
import { closeDb, createTestUser, dbAvailable, getDb, resetDatabase } from './helpers.js';

describe('support role sync rules', () => {
  const ids = Object.fromEntries([
    ...LEVEL_ROLES.map((role) => [role.key, `r-${role.key}`]),
    ['top10', 'r-top10'],
    ['champion', 'r-champ'],
    ['supporter', 'r-sup'],
  ]);

  it('picks the highest level tier', () => {
    expect(levelRoleKey({ level: 9 })).toBeNull();
    expect(levelRoleKey({ level: 10 })).toBe('level_10');
    expect(levelRoleKey({ level: 63 })).toBe('level_50');
    expect(levelRoleKey({ level: 3, prestige: 1 })).toBe('level_100');
  });

  it('only touches managed roles', () => {
    const desired = desiredRoleKeys({ user: { level: 30 }, booster: true, top10: false, champion: true });
    expect([...desired].sort()).toEqual(['champion', 'level_25', 'supporter']);
    const { add, remove } = roleChanges(['r-level_10', 'r-top10', 'unrelated', 'r-sup'], desired, ids);
    expect(add.sort()).toEqual(['r-champ', 'r-level_25']);
    expect(remove.sort()).toEqual(['r-level_10', 'r-top10']);
    expect(roleChanges(['unrelated'], new Set(), ids)).toEqual({ add: [], remove: [] });
  });
});

describe.skipIf(!dbAvailable())('support services', () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => closeDb());

  it('tickets: limit per user, claim, close, rating and idle detection', async () => {
    const user = await createTestUser();
    const opened = [];
    for (let i = 0; i < MAX_OPEN_TICKETS; i++) {
      await assertCanOpen(user.id);
      opened.push(
        await openTicket({
          userId: user.id,
          guildId: 'g',
          channelId: `thread-${i}`,
          category: 'help',
          subject: 'Help me',
        }),
      );
    }
    await expect(assertCanOpen(user.id)).rejects.toMatchObject({ key: 'support:tickets.errors.too_many' });
    await expect(
      openTicket({ userId: user.id, guildId: 'g', channelId: 'x', category: 'nope' }),
    ).rejects.toThrow();
    const claimed = await claimTicket({ ticketId: opened[0].id, staffId: 'staff-1' });
    expect(claimed.status).toBe('claimed');
    await expect(rateTicket({ ticketId: opened[0].id, userId: user.id, rating: 5 })).rejects.toMatchObject({
      key: 'support:tickets.errors.not_found',
    });
    const closed = await closeTicket({ ticketId: opened[0].id, closedBy: 'staff-1', reason: 'solved' });
    expect(closed.status).toBe('closed');
    await expect(closeTicket({ ticketId: opened[0].id, closedBy: 'staff-1' })).rejects.toMatchObject({
      key: 'support:tickets.errors.closed',
    });
    expect((await rateTicket({ ticketId: opened[0].id, userId: user.id, rating: 4 })).rating).toBe(4);
    await assertCanOpen(user.id); // one slot free again
    await getDb()
      .update(tickets)
      .set({ lastActivityAt: new Date(Date.now() - 50 * 3_600_000) })
      .where(eq(tickets.id, opened[1].id));
    expect((await idleTickets()).map((ticket) => ticket.id)).toEqual([opened[1].id]);
  });

  it('verification needs an old enough account; the join bonus is paid once from the events budget', async () => {
    const user = await createTestUser();
    expect(() => assertCanVerify(user)).not.toThrow();
    expect(() =>
      assertCanVerify({
        ...user,
        discordCreatedAt: new Date(),
        id: String(BigInt(Date.now() - 1_420_070_400_000) << 22n),
      }),
    ).toThrow();
    const budget = await getBalance(null, sys('events'));
    const bonus = await claimJoinBonus(user.id);
    expect(bonus).toBeGreaterThan(0n);
    expect((await getUserBalances(null, user.id)).wallet).toBe(bonus);
    expect(await getBalance(null, sys('events'))).toBe(budget - bonus);
    expect(await claimJoinBonus(user.id)).toBe(0n);
    expect((await getUser(user.id)).flags.supportBonus).toBeTruthy();
    await updateUser(null, user.id, { flags: {} });
    expect(await auditLedger()).toMatchObject({ ok: true });
  });
});
