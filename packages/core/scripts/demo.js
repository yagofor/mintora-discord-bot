/**
 * Development only: fills the database with a small, believable demo world
 * (players, payments, casino rounds, command logs, history snapshots, a ban
 * with an appeal, a security flag, a giveaway…) so the panel and the bot can
 * be explored without real traffic. Money only moves through the ledger, so
 * the supply invariant holds. Usage: pnpm db:demo
 */
import { randomInt } from 'node:crypto';
import { getEnv } from '@mintora/config';
import {
  closeDb,
  commandLogs,
  economySnapshots,
  getDb,
  guildConfigs,
  guildUsers,
  monetaryProposals,
  users,
} from '@mintora/db';
import { count, eq, sql } from 'drizzle-orm';
import { seedAll } from '../src/bootstrap/index.js';
import { balanceBankroll, playInstant } from '../src/casino/index.js';
import { loadItems } from '../src/items/index.js';
import { refreshLeaderboards } from '../src/leaderboards/index.js';
import { auditLedger, bank as bankRef, post, sys, wallet } from '../src/ledger/index.js';
import { banUser, createAppeal } from '../src/moderation/bans.js';
import { getMonetaryState, refreshMonetary } from '../src/monetary/index.js';
import { refreshNetWorth } from '../src/networth/index.js';
import { createNews } from '../src/news/index.js';
import { flag } from '../src/security/index.js';
import { loadSettings } from '../src/settings/index.js';
import { createGiveaway, toggleEntry } from '../src/support/giveaways.js';
import { ensureUser } from '../src/users/index.js';

if (getEnv().NODE_ENV === 'production' && !process.argv.includes('--force')) {
  console.error('✖ db:demo refuses to run with NODE_ENV=production (pass --force if you really mean it).');
  process.exit(1);
}

const NAMES = [
  'mintmaster',
  'coinwhisper',
  'ledgerlord',
  'nova_trader',
  'quietbaker',
  'ironpick',
  'tidecaller',
  'lumberjill',
  'cropcircle',
  'shortseller',
  'bluechip',
  'dicegoblin',
  'goldfinch',
  'vaultkeeper',
  'mapleleaf',
  'stormfront',
  'pixelfarmer',
  'nightshift',
  'ricochet',
  'fernweh',
  'brightside',
  'copperkettle',
  'saltwater',
  'lowtide',
  'hightide',
  'grainmill',
  'redcandle',
  'greencandle',
  'paperhands',
  'diamondhands',
  'snowpea',
  'thunderbean',
  'oakbarrel',
  'silverline',
  'moonlit',
  'sunbaked',
  'quartz',
  'harborfox',
  'tinkerbolt',
  'ambergris',
];
const GUILDS = [
  { guildId: '900200000000000001', name: 'Mint Valley', memberCount: 1840, locale: 'en' },
  { guildId: '900200000000000002', name: 'Gece Kuşları', memberCount: 620, locale: 'tr' },
  { guildId: '900200000000000003', name: 'Pixel Harbor', memberCount: 3210, locale: 'en' },
];
const COMMANDS = [
  'balance',
  'daily',
  'work',
  'casino coinflip',
  'casino dice',
  'stocks buy',
  'market sell',
  'profile',
  'leaderboard',
  'quests',
  'shop',
  'bank deposit',
  'pay',
  'craft',
  'economy',
];
const HOUR = 3_600_000;
const pick = (list) => list[randomInt(list.length)];
const between = (min, max) => min + randomInt(max - min + 1);

const db = getDb();
try {
  await seedAll({ db });
  await loadSettings(db);
  await loadItems(db);
  await refreshMonetary(db);

  const [{ existing }] = await db
    .select({ existing: count() })
    .from(users)
    .where(sql`${users.id} LIKE '9001%'`);
  if (Number(existing) > 0) {
    console.log('ℹ demo data already present — nothing to do.');
  } else {
    await db.insert(guildConfigs).values(GUILDS).onConflictDoNothing();

    const players = [];
    for (const [index, name] of NAMES.entries()) {
      const id = `9001${String(index + 1).padStart(14, '0')}`;
      await ensureUser({ id, username: name, globalName: name.replace(/_/g, ' ') });
      const level = between(1, index < 5 ? 80 : 45);
      await db
        .update(users)
        .set({
          level,
          xp: between(0, 900),
          totalXp: level * between(300, 600),
          dailyStreak: between(0, 40),
          bestStreak: between(10, 60),
          createdAt: new Date(Date.now() - between(1, 60) * 24 * HOUR),
          lastActiveAt: new Date(Date.now() - between(0, 72) * HOUR),
          lastDailyAt: new Date(Date.now() - between(1, 30) * HOUR),
        })
        .where(eq(users.id, id));
      players.push({ id, level });
    }

    await db.transaction(async (tx) => {
      for (const player of players) {
        const coins = BigInt(between(2_000, player.level > 30 ? 2_500_000 : 250_000));
        await post(tx, [
          {
            from: sys('treasury'),
            to: wallet(player.id),
            amount: coins,
            type: 'demo_grant',
            userId: player.id,
          },
        ]);
        const saved = coins / BigInt(between(2, 5));
        await post(tx, [
          {
            from: wallet(player.id),
            to: bankRef(player.id),
            amount: saved,
            type: 'bank_deposit',
            userId: player.id,
          },
        ]);
      }
      for (let i = 0; i < 80; i++) {
        const from = pick(players);
        const to = pick(players);
        if (from.id === to.id) continue;
        await post(tx, [
          {
            from: wallet(from.id),
            to: wallet(to.id),
            amount: BigInt(between(50, 1_500)),
            type: 'pay',
            userId: from.id,
            counterpartyId: to.id,
          },
        ]).catch(() => {});
      }
    });

    await balanceBankroll({ db });
    let rounds = 0;
    for (let i = 0; i < 150; i++) {
      const player = pick(players.filter((entry) => entry.level >= 5));
      const game = pick(['coinflip', 'dice', 'slots']);
      const params =
        game === 'coinflip'
          ? { side: pick(['heads', 'tails']) }
          : game === 'dice'
            ? { target: between(20, 80), over: true }
            : {};
      try {
        await playInstant({
          userId: player.id,
          game,
          bet: BigInt(between(50, 2_000)),
          params,
          operationId: `demo-casino-${i}-${Date.now()}`,
          guildId: pick(GUILDS).guildId,
        });
        rounds++;
      } catch {
        // locked game, insufficient funds or limits — fine for demo data
      }
    }

    const logs = Array.from({ length: 600 }, () => {
      const player = pick(players);
      const success = randomInt(100) > 2;
      return {
        userId: player.id,
        guildId: pick(GUILDS).guildId,
        command: pick(COMMANDS),
        options: {},
        success,
        error: success ? null : pick(['cooldown', 'insufficient_funds', 'level_locked']),
        latencyMs: between(35, 420),
        shardId: 0,
        createdAt: new Date(Date.now() - randomInt(24 * HOUR)),
      };
    });
    await db.insert(commandLogs).values(logs);
    await db
      .insert(guildUsers)
      .values(
        players.flatMap((player) =>
          GUILDS.filter(() => randomInt(3) > 0).map((guild) => ({
            guildId: guild.guildId,
            userId: player.id,
            commands: between(1, 300),
          })),
        ),
      )
      .onConflictDoNothing();

    const [{ snapshots }] = await db.select({ snapshots: count() }).from(economySnapshots);
    if (Number(snapshots) < 24) {
      const state = await getMonetaryState(db, { fresh: true });
      const rows = [];
      for (let hour = 7 * 24; hour >= 1; hour--) {
        const drift = hour / (7 * 24);
        const cpi = state.cpi * (1 - drift * 0.018) + Math.sin(hour / 9) * 0.12;
        rows.push({
          takenAt: new Date(Date.now() - hour * HOUR),
          totalSupply: state.totalSupply,
          circulating: BigInt(Math.round(Number(state.totalSupply) * (0.04 + (1 - drift) * 0.01))),
          treasury: BigInt(Math.round(Number(state.treasury) * (1 + drift * 0.004))),
          cpi,
          inflation7d: 0.004 + Math.sin(hour / 20) * 0.002,
          policyRate: state.policyRate,
          confidence: 72 + Math.sin(hour / 15) * 4,
          gdp: 100_000 + randomInt(40_000),
          velocity: 1.8 + Math.sin(hour / 12) * 0.3,
          gini: 0.46 + Math.sin(hour / 30) * 0.02,
          activeUsers24h: 18 + Math.round(Math.sin(hour / 6) * 6 + (1 - drift) * 10),
          activeUsers7d: 40,
          totalUsers: players.length,
          guilds: GUILDS.length,
          txCount24h: 300 + randomInt(200),
          phase: 'stable',
          goldPrice: 2_000 + Math.sin(hour / 10) * 40,
        });
      }
      await db.insert(economySnapshots).values(rows);
    }

    const offender = players.at(-1);
    const ban = await banUser({
      userId: offender.id,
      reason: 'Funnelling starter rewards from alt accounts',
      moderatorId: getEnv().OWNER_IDS[0] ?? '900000000000000001',
      source: 'panel',
      notifyUser: false,
    });
    await createAppeal({
      userId: offender.id,
      banId: ban.id,
      text: 'Those accounts belong to my siblings, we play from the same home network. Sorry for the trouble!',
    });
    await banUser({
      userId: players.at(-2).id,
      reason: 'Spamming the support server',
      durationMs: 3 * 24 * HOUR,
      moderatorId: getEnv().OWNER_IDS[0] ?? '900000000000000001',
      source: 'panel',
      notifyUser: false,
    });
    await flag(db, { userId: players[3].id, kind: 'alt_funnel', severity: 2, details: { senders: 4 } });

    const giveaway = await createGiveaway({
      guildId: getEnv().SUPPORT_GUILD_ID || GUILDS[0].guildId,
      channelId: '900300000000000001',
      title: 'Weekend treasure',
      prize: { coins: 50_000 },
      winners: 3,
      durationMs: 20 * HOUR,
      requirements: { minLevel: 1, minAccountDays: 0 },
    });
    for (const player of players.slice(0, 12))
      await toggleEntry({ giveawayId: giveaway.id, userId: player.id }).catch(() => {});

    await db.insert(monetaryProposals).values({
      kind: 'stimulus',
      amount: 50_000_000n,
      reason: 'treasury below critical reserve (demo)',
      meta: { demo: true },
    });
    await createNews(db, {
      kind: 'record',
      headlineKey: 'news:jackpot',
      params: { amount: '182500', user: players[0].id },
      ttlHours: 48,
    });
    await createNews(db, {
      kind: 'sector',
      headlineKey: 'news:sector.good.mining',
      params: {},
      ttlHours: 24,
    }).catch(() => {});

    for (const player of players) await refreshNetWorth(db, player.id);
    await refreshLeaderboards({ db });
    console.log(
      `✔ ${players.length} players, ${GUILDS.length} servers, ${rounds} casino rounds, ${logs.length} command logs`,
    );
  }
  const report = await auditLedger(db);
  console.log(report.ok ? '✔ ledger balanced' : '✖ ledger mismatch', report.difference.toString());
} catch (error) {
  console.error('✖ demo data failed:', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
