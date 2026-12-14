import { getEnv, getVersion } from '@mintora/config';
import { createLogger, news, setting } from '@mintora/core';
import { TICKET_IDLE_HOURS } from '@mintora/core/content/support.js';
import { getDb } from '@mintora/core/db.js';
import { computeBoard, leaderboardPage } from '@mintora/core/leaderboards/index.js';
import { economyReport } from '@mintora/core/monetary/report.js';
import { releaseNotes } from '@mintora/core/support/changelog.js';
import {
  saveSupportLayout,
  supportChannel,
  supportLocale,
  supportMessage,
  supportRole,
} from '@mintora/core/support/config.js';
import {
  createGiveaway,
  dueGiveaways,
  endGiveaway,
  markPlanned,
  plannedGiveaways,
  setGiveawayMessage,
} from '@mintora/core/support/giveaways.js';
import {
  dueLiveEvents,
  endLiveEvent,
  planLiveEvent,
  setEventMessage,
  startLiveEvent,
} from '@mintora/core/support/live-events.js';
import { desiredRoleKeys, roleChanges } from '@mintora/core/support/rolesync.js';
import { closeTicket, idleTickets, touchTicket } from '@mintora/core/support/tickets.js';
import { snowflakeDate } from '@mintora/core/util/time.js';
import {
  economySnapshots,
  guildConfigs,
  jobRuns,
  seasons,
  shardStatus,
  users,
  worldState,
} from '@mintora/db';
import {
  alert,
  changelogCard,
  createNotifier,
  dailyReportCard,
  formatter,
  giveawayView,
  liveEventView,
  liveLeaderboardCard,
  newsArticleView,
  statusCard,
  translateSelect,
  view,
} from '@mintora/discord-ui';
import { translator } from '@mintora/i18n';
import { Routes } from 'discord.js';
import { count, desc, eq, gt, inArray } from 'drizzle-orm';
import { job } from '../scheduler.js';
import { announceToGuilds } from './announce.js';

const log = createLogger('support-jobs');
let discord;
const rest = () => {
  discord ??= createNotifier({ token: getEnv().DISCORD_TOKEN });
  return discord;
};

async function lastChampion() {
  const [season] = await getDb()
    .select()
    .from(seasons)
    .where(eq(seasons.status, 'ended'))
    .orderBy(desc(seasons.id))
    .limit(1);
  return season?.results?.winners?.[0]?.userId ?? null;
}

/** Keeps level tiers, Top 10, Season Champion and Supporter roles in sync. */
export async function syncSupportRoles({ api = rest(), db = getDb() } = {}) {
  const guildId = getEnv().SUPPORT_GUILD_ID;
  const roleIds = setting('support').roles ?? {};
  if (!guildId || !api.enabled || !Object.keys(roleIds).length) return { skipped: true };
  const top10 = new Set((await computeBoard('networth', { db, limit: 10 })).map((entry) => entry.userId));
  const champion = await lastChampion();
  let after = '0';
  let members = 0;
  let changed = 0;
  for (;;) {
    const batch = await api.rest.get(Routes.guildMembers(guildId), {
      query: new URLSearchParams({ limit: '1000', after }),
    });
    if (!batch.length) break;
    const humans = batch.filter((member) => !member.user.bot);
    const rows = humans.length
      ? await db
          .select()
          .from(users)
          .where(
            inArray(
              users.id,
              humans.map((member) => member.user.id),
            ),
          )
      : [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const member of humans) {
      members++;
      const desired = desiredRoleKeys({
        user: byId.get(member.user.id),
        booster: Boolean(member.premium_since),
        top10: top10.has(member.user.id),
        champion: champion === member.user.id,
      });
      const { add, remove } = roleChanges(member.roles, desired, roleIds);
      for (const id of add) {
        await api
          .addRole(guildId, member.user.id, id, 'Mintora role sync')
          .catch((error) => log.debug({ err: error }, 'add role failed'));
        changed++;
      }
      for (const id of remove) {
        await api
          .removeRole(guildId, member.user.id, id, 'Mintora role sync')
          .catch((error) => log.debug({ err: error }, 'remove role failed'));
        changed++;
      }
    }
    after = batch.at(-1).user.id;
    if (batch.length < 1000) break;
  }
  return { members, changed };
}

/** Closes tickets whose thread had no message for two days. */
export async function closeIdleTickets({ api = rest(), now = new Date() } = {}) {
  let closed = 0;
  for (const ticket of await idleTickets({ now })) {
    const channel =
      api.enabled && ticket.channelId
        ? await api.rest.get(Routes.channel(ticket.channelId)).catch(() => null)
        : null;
    const lastAt = channel?.last_message_id ? snowflakeDate(channel.last_message_id) : ticket.lastActivityAt;
    if (now - lastAt < TICKET_IDLE_HOURS * 3_600_000) {
      await touchTicket(ticket.id, lastAt);
      continue;
    }
    await closeTicket({ ticketId: ticket.id, closedBy: 'system', reason: 'inactive' });
    if (channel)
      await api.rest
        .patch(Routes.channel(ticket.channelId), { body: { archived: true, locked: true } })
        .catch(() => {});
    closed++;
  }
  return { closed };
}

const i18n = () => ({ t: translator(supportLocale()), f: formatter(supportLocale()) });
const ready = (api) => Boolean(getEnv().SUPPORT_GUILD_ID && api.enabled);

/* ───────────── giveaways ───────────── */

export async function runGiveaways({ api = rest(), now = new Date() } = {}) {
  if (!ready(api)) return { skipped: true };
  const guildId = getEnv().SUPPORT_GUILD_ID;
  const { t } = i18n();
  let ended = 0;
  for (const due of await dueGiveaways({ now })) {
    const { giveaway, winners } = await endGiveaway({ giveawayId: due.id });
    ended++;
    if (giveaway.messageId)
      await api.edit(giveaway.channelId, giveaway.messageId, giveawayView(i18n(), giveaway)).catch(() => {});
    if (winners.length) {
      const users = winners.map((entry) => `<@${entry.userId}>`).join(' ');
      await api
        .send(
          giveaway.channelId,
          view(alert('success', t('support:giveaways.congrats', { users, title: giveaway.title })), {
            mentions: { users: winners.map((entry) => entry.userId) },
          }),
        )
        .catch(() => {});
    }
  }
  const channelId = supportChannel('giveaways');
  let started = 0;
  if (channelId) {
    for (const spec of await plannedGiveaways({ now })) {
      const giveaway = await createGiveaway({
        guildId,
        channelId,
        title: t(`support:giveaways.titles.${spec.kind}`, { milestone: spec.milestone ?? '' }),
        prize: spec.prize,
        winners: spec.winners,
        durationMs: spec.hours * 3_600_000,
        requirements: { minLevel: 3, minAccountDays: 7, kind: spec.kind, milestone: spec.milestone ?? null },
        auto: true,
      });
      const message = await api.send(
        channelId,
        giveawayView(i18n(), giveaway, { ping: supportRole('ping_giveaways') }),
      );
      await setGiveawayMessage(giveaway.id, message.id);
      await markPlanned(spec);
      started++;
    }
  }
  return { ended, started };
}

/* ───────────── live events ───────────── */

export async function runLiveEvents({ api = rest(), now = new Date() } = {}) {
  if (!ready(api)) return { skipped: true };
  let ended = 0;
  for (const due of await dueLiveEvents({ now })) {
    const { event } = await endLiveEvent({ eventId: due.id });
    ended++;
    if (event.messageId && event.channelId)
      await api.edit(event.channelId, event.messageId, liveEventView(i18n(), event)).catch(() => {});
  }
  const channelId = supportChannel('events');
  const plan = channelId ? await planLiveEvent({ guildId: getEnv().SUPPORT_GUILD_ID, now }) : null;
  if (!plan) return { ended, started: null };
  const event = await startLiveEvent({
    type: plan.type,
    guildId: getEnv().SUPPORT_GUILD_ID,
    channelId,
    locale: supportLocale(),
    now,
  });
  const message = await api.send(
    channelId,
    liveEventView(i18n(), event, { ping: supportRole('ping_events') }),
  );
  await setEventMessage(event.id, message.id);
  return { ended, started: event.type };
}

/* ───────────── live channels ───────────── */

/** Discord errors that mean the stored panel message no longer exists. */
const MESSAGE_GONE = new Set([10008 /* Unknown Message */, 10003 /* Unknown Channel */]);

async function upsertPanel(api, channelKey, messageKey, payload) {
  const channelId = supportChannel(channelKey);
  if (!channelId) return null;
  const messageId = supportMessage(messageKey);
  if (messageId) {
    try {
      await api.edit(channelId, messageId, payload);
      return messageId;
    } catch (error) {
      // Only post a replacement when the message is really gone. A network
      // blip, a 5xx or a rate limit used to post a duplicate panel every time.
      if (!MESSAGE_GONE.has(error?.code)) throw error;
    }
  }
  const message = await api.send(channelId, payload);
  await saveSupportLayout({ messages: { [messageKey]: message.id } });
  return message.id;
}

export async function postLiveLeaderboard({ api = rest() } = {}) {
  if (!ready(api)) return { skipped: true };
  const [networth, level, weekly] = await Promise.all(
    ['networth', 'level', 'weekly'].map((board) => leaderboardPage(board).then((page) => page.entries)),
  );
  await upsertPanel(
    api,
    'leaderboard',
    'leaderboard',
    liveLeaderboardCard(i18n(), { networth, level, weekly }),
  );
  return { ok: true };
}

export async function postNews({ api = rest(), db = getDb() } = {}) {
  if (!ready(api)) return { skipped: true };
  const channelId = supportChannel('news');
  if (!channelId) return { skipped: true };
  const items = await news.unpostedNews(db, { limit: 5 });
  for (const item of items)
    await api
      .send(
        channelId,
        newsArticleView(i18n(), item, { rows: [[translateSelect(i18n().t, 'news', item.id)]] }),
      )
      .catch((error) => log.debug({ err: error }, 'news post failed'));
  if (items.length)
    await news.markNewsPosted(
      db,
      items.map((item) => item.id),
    );
  return { posted: items.length };
}

export async function postDailyReport({ api = rest() } = {}) {
  if (!ready(api)) return { skipped: true };
  const channelId = supportChannel('news');
  if (!channelId) return { skipped: true };
  await api.send(channelId, dailyReportCard(i18n(), await economyReport({ hours: 24 })));
  return { posted: 1 };
}

export async function updateStatusPanel({ api = rest(), db = getDb() } = {}) {
  if (!ready(api)) return { skipped: true };
  const shards = await db.select().from(shardStatus).orderBy(shardStatus.shardId);
  const failing = await db.select().from(jobRuns).where(gt(jobRuns.failures, 0)).limit(10);
  await upsertPanel(
    api,
    'status',
    'status',
    statusCard(i18n(), { shards, failing: failing.filter((entry) => entry.lastError) }),
  );
  return { shards: shards.length };
}

const signedPct = (f, fraction) => `${fraction > 0 ? '+' : ''}${f.pct(fraction)}`;

export async function updateStatChannels({ api = rest(), db = getDb() } = {}) {
  if (!ready(api)) return { skipped: true };
  const { t, f } = i18n();
  const [{ players }] = await db
    .select({ players: count() })
    .from(users)
    .where(gt(users.lastActiveAt, new Date(Date.now() - 30 * 86_400_000)));
  const [{ servers }] = await db
    .select({ servers: count() })
    .from(guildConfigs)
    .where(eq(guildConfigs.active, true));
  const [latest] = await db
    .select({ inflation7d: economySnapshots.inflation7d })
    .from(economySnapshots)
    .orderBy(desc(economySnapshots.takenAt))
    .limit(1);
  const names = {
    stat_players: t('support:live.stats.players', { count: f.compact(Number(players)) }),
    stat_servers: t('support:live.stats.servers', { count: f.compact(Number(servers)) }),
    // weekly inflation, not the CPI level: a price index of 100 reads like "100 % inflation"
    stat_cpi: t('support:live.stats.inflation', { value: signedPct(f, latest?.inflation7d ?? 0) }),
  };
  let renamed = 0;
  for (const [key, name] of Object.entries(names)) {
    const channelId = supportChannel(key);
    if (!channelId) continue;
    await api.rest
      .patch(Routes.channel(channelId), { body: { name } })
      .then(() => renamed++)
      .catch(() => {});
  }
  return { renamed };
}

export async function postChangelog({ api = rest(), db = getDb() } = {}) {
  if (!api.enabled) return { skipped: true };
  const version = getVersion();
  const [row] = await db.select().from(worldState).where(eq(worldState.key, 'support:version'));
  if (row?.value?.version === version) return { posted: false };
  const channelId = ready(api) ? supportChannel('changelog') : null;
  if (channelId)
    await api
      .send(channelId, changelogCard(i18n(), version, releaseNotes(version, supportLocale())))
      .catch(() => {});
  // every server's announcement channel gets the release notes in its own language
  const announced = await announceToGuilds(
    (guildI18n) =>
      changelogCard(guildI18n, version, releaseNotes(version, guildI18n.locale), { translate: false }),
    { api, db },
  ).catch((error) => {
    log.warn({ err: error }, 'changelog announcement failed');
    return { sent: 0 };
  });
  await db
    .insert(worldState)
    .values({ key: 'support:version', value: { version } })
    .onConflictDoUpdate({ target: worldState.key, set: { value: { version }, updatedAt: new Date() } });
  return { posted: Boolean(channelId), announced: announced.sent, version };
}

job('support-roles', '*/15 * * * *', async () => syncSupportRoles());
job('support-tickets', '20 * * * *', async () => closeIdleTickets());
job('support-giveaways', '* * * * *', async () => runGiveaways());
job('support-events', '* * * * *', async () => runLiveEvents());
job('support-leaderboard', '*/10 * * * *', async () => postLiveLeaderboard());
job('support-news', '*/5 * * * *', async () => postNews());
job('support-report', '7 9 * * *', async () => postDailyReport());
job('support-status', '*/5 * * * *', async () => updateStatusPanel());
job('support-stats', '*/10 * * * *', async () => updateStatChannels());
job('support-changelog', '3 * * * *', async () => postChangelog());
