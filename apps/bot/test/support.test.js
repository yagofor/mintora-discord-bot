import { resetEnvCache } from '@mintora/config';
import { SUPPORT_CHANNELS, SUPPORT_ROLES } from '@mintora/core/content/support.js';
import { setting } from '@mintora/core/settings/index.js';
import { ticketByChannel } from '@mintora/core/support/tickets.js';
import { updateUser } from '@mintora/core/users/index.js';
import { inspectPayload } from '@mintora/discord-ui';
import { translator } from '@mintora/i18n';
import { Collection } from 'discord.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, createTestUser, dbAvailable, resetDatabase } from '../../../packages/core/test/helpers.js';
import { syncSupportRoles } from '../../worker/src/jobs/support.js';
import supportComponents, { ticketCard } from '../src/components/support.js';
import { guidePanel, rolesPanel, rulesPanel, ticketPanel } from '../src/support/panels.js';
import { overwritesFor, setupAutoMod, setupSupportGuild } from '../src/support/setup.js';
import { fakeContext } from './fake-context.js';

/** Minimal in-memory Discord guild for the setup routine. */
function fakeGuild() {
  let next = 1_000;
  const newId = () => String(next++);
  const roles = new Collection();
  const channels = new Collection();
  const makeChannel = ({ name, type, parent }) => {
    const messages = new Collection();
    const threads = [];
    const channel = {
      id: newId(),
      name,
      type,
      parentId: parent ?? null,
      isTextBased: () => type === 0,
      messages: {
        fetch: async (id) => {
          if (typeof id === 'string') {
            const message = messages.get(id);
            if (!message) throw new Error('Unknown Message');
            return message;
          }
          return new Collection();
        },
      },
      send: async (payload) => {
        const message = {
          id: newId(),
          payload,
          edit: async (next) => Object.assign(message, { payload: next }),
        };
        messages.set(message.id, message);
        return message;
      },
      threads: {
        create: async ({ name: threadName }) => {
          const thread = makeChannel({ name: threadName, type: 12, parent: channel.id });
          thread.members = { add: async () => {} };
          threads.push(thread);
          channels.set(thread.id, thread);
          return thread;
        },
      },
      sent: messages,
      created: threads,
    };
    return channel;
  };
  const guild = {
    id: 'support-guild',
    client: { user: { id: 'bot' } },
    roles: {
      cache: roles,
      everyone: { id: 'everyone' },
      fetch: async () => roles,
      create: async ({ name }) => {
        const role = { id: newId(), name };
        roles.set(role.id, role);
        return role;
      },
    },
    channels: {
      cache: channels,
      fetch: async (id) => (id ? (channels.get(id) ?? null) : channels),
      create: async (options) => {
        const channel = makeChannel(options);
        channels.set(channel.id, channel);
        return channel;
      },
    },
    autoModerationRules: {
      rules: [],
      fetch: async () => new Collection(),
      create: async (body) => guild.autoModerationRules.rules.push(body),
    },
  };
  return guild;
}

const ok = (payload) => {
  const report = inspectPayload(payload);
  expect(report.problems).toEqual([]);
  return report;
};

describe.skipIf(!dbAvailable())('support server automation', () => {
  let guild;
  let user;
  beforeAll(async () => {
    process.env.SUPPORT_GUILD_ID = 'support-guild';
    resetEnvCache();
    await resetDatabase();
    guild = fakeGuild();
    user = await createTestUser();
    await updateUser(null, user.id, { level: 30 });
  });
  afterAll(async () => closeDb());

  it.each(['en', 'tr'])('panels render (%s)', (locale) => {
    const t = translator(locale);
    for (const render of [rulesPanel, rolesPanel, ticketPanel, guidePanel]) ok(render({ t }));
  });

  it('access levels translate into permission overwrites', () => {
    const ids = { everyone: 'e', verified: 'v', staff: 's', bot: 'b' };
    expect(overwritesFor('staff', ids).find((entry) => entry.id === 'e').deny.length).toBe(1);
    expect(overwritesFor('verified', ids).find((entry) => entry.id === 'v').allow.length).toBe(3);
    expect(overwritesFor('board', ids).find((entry) => entry.id === 'v').deny.length).toBeGreaterThan(0);
  });

  it('setup creates everything once and only reuses afterwards', async () => {
    const first = await setupSupportGuild(guild);
    expect(first.created.filter((entry) => entry.startsWith('@'))).toHaveLength(SUPPORT_ROLES.length);
    expect(
      Object.keys(setting('support').channels).filter((key) => !key.startsWith('category_')),
    ).toHaveLength(SUPPORT_CHANNELS.length);
    expect(Object.keys(setting('support').messages)).toEqual(
      expect.arrayContaining(['rules', 'roles', 'tickets', 'guide']),
    );
    const second = await setupSupportGuild(guild);
    expect(second.created).toEqual([]);
    expect(second.reused.length).toBe(first.created.length);
    const automod = await setupAutoMod(guild);
    expect(automod.every((entry) => entry.ok)).toBe(true);
    expect(guild.autoModerationRules.rules).toHaveLength(4);
  });

  it('opens a ticket in a private thread and renders the ticket card', async () => {
    const ctx = fakeContext(user, {
      locale: 'en',
      prefix: 'support',
      guildId: 'support-guild',
      fields: { subject: 'Lost coins', details: 'My coins disappeared after a trade.' },
    });
    ctx.interaction.isModalSubmit = () => true;
    ctx.interaction.guild = guild;
    ctx.parsed = { prefix: 'support', action: 'ticketm', owner: user.id, args: ['help'] };
    await supportComponents.modals.ticketm(ctx);
    const reply = ok(ctx.sent.at(-1).payload);
    expect(JSON.stringify(reply.json)).toContain('<#');
    const ticketsChannel = guild.channels.cache.get(setting('support').channels.tickets);
    const thread = ticketsChannel.created[0];
    const ticket = await ticketByChannel(thread.id);
    expect(ticket.subject).toBe('Lost coins');
    ok([...thread.sent.values()][0].payload);
    ok(ticketCard({ ...ticket, status: 'closed', closeReason: 'done' }));
  });

  it('role sync adds and removes only managed roles', async () => {
    const roleIds = setting('support').roles;
    const calls = [];
    const api = {
      enabled: true,
      rest: {
        get: async () => [
          {
            user: { id: user.id, bot: false },
            roles: [roleIds.level_10, roleIds.verified],
            premium_since: '2026-01-01T00:00:00Z',
          },
          { user: { id: 'bot-x', bot: true }, roles: [] },
        ],
      },
      addRole: async (_guild, member, role) => calls.push(['add', member, role]),
      removeRole: async (_guild, member, role) => calls.push(['remove', member, role]),
    };
    const result = await syncSupportRoles({ api });
    expect(result.members).toBe(1);
    expect(calls).toEqual(
      expect.arrayContaining([
        ['add', user.id, roleIds.level_25],
        ['add', user.id, roleIds.supporter],
        ['remove', user.id, roleIds.level_10],
      ]),
    );
    expect(calls.some(([, , role]) => role === roleIds.verified)).toBe(false);
  });
});
