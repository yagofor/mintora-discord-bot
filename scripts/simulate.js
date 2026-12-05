/**
 * Economy simulator: `pnpm sim --agents 300 --days 30`.
 *
 * Builds a throw-away `mintora_sim` database, then lets simulated players use
 * the real core services (daily rewards, quick shifts, market, bank, casino,
 * stocks, transfers, shop, quests) while the worker's own scheduled jobs run
 * on a virtual clock (monetary tick, interest, taxes, dividends, lottery…).
 * Both JavaScript (`Date`) and SQL (`now()`) see the simulated time, so a
 * month passes in minutes. Prints a daily table and checks the ledger.
 *
 * Options: --agents N  --days N  --step MINUTES (15)  --seed N  --out FILE
 *          --mint PERCENT --mint-day N   print PERCENT % of the supply at the start of day N
 */

import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { clock } from './sim/clock.js';

const { values: args } = parseArgs({
  options: {
    agents: { type: 'string', default: '300' },
    days: { type: 'string', default: '30' },
    step: { type: 'string', default: '15' },
    seed: { type: 'string', default: '42' },
    out: { type: 'string', default: 'sim-report.json' },
    concurrency: { type: 'string', default: '8' },
    db: { type: 'string', default: 'mintora_sim' },
    mint: { type: 'string' },
    'mint-day': { type: 'string', default: '10' },
  },
});
const AGENTS = Number(args.agents);
const DAYS = Number(args.days);
const STEP = Number(args.step) * 60_000;
const CONCURRENCY = Number(args.concurrency);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/* ── Environment: a dedicated database, quiet logs ─────────────────────── */
await import('../packages/config/src/index.js'); // loads .env without parsing it yet
if (process.env.NODE_ENV === 'production') {
  console.error('✖ the simulator refuses to run with NODE_ENV=production');
  process.exit(1);
}
const baseUrl = new URL(process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/mintora');
const simUrl = new URL(baseUrl);
if (!/^[a-z0-9_]+$/.test(args.db)) throw new Error('--db must be a plain database name');
simUrl.pathname = `/${args.db}`;
const adminUrl = new URL(baseUrl);
adminUrl.pathname = '/postgres';
process.env.DATABASE_URL = simUrl.toString();
process.env.LOG_LEVEL = process.env.SIM_LOG_LEVEL ?? 'fatal';

const { sql } = await import('drizzle-orm');
const { createDb, getDb, closeDb, runMigrations, users } = await import('../packages/db/src/index.js');

{
  const admin = createDb(adminUrl.toString(), { max: 1 });
  await admin.execute(sql.raw(`DROP DATABASE IF EXISTS ${args.db} WITH (FORCE)`));
  await admin.execute(sql.raw(`CREATE DATABASE ${args.db}`));
  await admin.$pool.end();
  const setup = createDb(simUrl.toString(), { max: 1 });
  await runMigrations(setup);
  // Unqualified now() resolves to sim.now() once sim precedes pg_catalog in the search path.
  await setup.execute(
    sql.raw(`
    CREATE SCHEMA sim;
    CREATE TABLE sim.clock (id int PRIMARY KEY, offset_ms bigint NOT NULL);
    INSERT INTO sim.clock VALUES (1, 0);
    CREATE FUNCTION sim.now() RETURNS timestamptz LANGUAGE sql STABLE AS
      $$ SELECT pg_catalog.now() + make_interval(secs => (SELECT offset_ms FROM sim.clock WHERE id = 1) / 1000.0) $$;
    ALTER DATABASE ${args.db} SET search_path = sim, public, pg_catalog;
  `),
  );
  await setup.$pool.end();
}

/* ── Core services (imported after the environment is final) ───────────── */
const core = '../packages/core/src';
const { seedAll } = await import(`${core}/bootstrap/index.js`);
const { loadSettings } = await import(`${core}/settings/index.js`);
const { loadItems } = await import(`${core}/items/index.js`);
const { useItem } = await import(`${core}/items/use.js`);
const monetary = await import(`${core}/monetary/index.js`);
const { auditLedger, getUserBalances } = await import(`${core}/ledger/index.js`);
const { ensureUser } = await import(`${core}/users/index.js`);
const { applyJob, startShift } = await import(`${core}/jobs/index.js`);
const { sellAll } = await import(`${core}/market/index.js`);
const { claimDaily, claimPeriodic } = await import(`${core}/economy/rewards.js`);
const { deposit, withdraw } = await import(`${core}/economy/bank.js`);
const { sendMoney } = await import(`${core}/economy/transfer.js`);
const { playInstant } = await import(`${core}/casino/index.js`);
const { buyShares, sellShares, listCompanies, portfolio } = await import(`${core}/stocks/trading.js`);
const { buyItem } = await import(`${core}/shop/index.js`);
const { claimQuests, ensureQuests } = await import(`${core}/progression/quests.js`);
const { refreshActiveNetWorths } = await import(`${core}/networth/index.js`);
const { getEnv } = await import('../packages/config/src/index.js');

const scheduler = await import('../apps/worker/src/scheduler.js');
await import('../apps/worker/src/jobs/index.js');
const workerRequire = createRequire(new URL('../apps/worker/package.json', import.meta.url));
const { Cron } = await import(pathToFileURL(workerRequire.resolve('croner')).href);

/** Jobs that need Discord (support server, DMs) are skipped. */
const SKIPPED_JOBS = /^(support-|reminders$)/;

/* ── Deterministic decisions ───────────────────────────────────────────── */
let seed = Number(args.seed) >>> 0;
const rand = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const chance = (p) => rand() < p;
const pick = (list) => list[Math.floor(rand() * list.length)];
const between = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pct = (amount, share) => (amount * BigInt(Math.round(share * 1000))) / 1000n;

let opCounter = 0;
const op = () => `sim-${++opCounter}`;
const errors = new Map();
const actions = new Map();
async function attempt(name, fn) {
  try {
    const result = await fn();
    actions.set(name, (actions.get(name) ?? 0) + 1);
    return result;
  } catch (error) {
    const reason = error.key ?? error.cause?.message ?? error.code ?? error.message;
    const key = `${name}: ${String(reason).slice(0, 70)}`;
    errors.set(key, (errors.get(key) ?? 0) + 1);
    return null;
  }
}

async function inParallel(items, fn) {
  let index = 0;
  const workers = Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (index < items.length) await fn(items[index++]);
  });
  await Promise.all(workers);
}

/* ── World setup ───────────────────────────────────────────────────────── */
const db = getDb();
async function setTime(ms) {
  const offset = clock.setTime(ms);
  await db.execute(sql`UPDATE sim.clock SET offset_ms = ${Math.round(offset)} WHERE id = 1`);
}

await seedAll({ db });
await loadSettings(db);
await loadItems(db);
await monetary.refreshMonetary(db);

const PERSONAS = {
  worker: { weight: 30, jobs: ['courier', 'barista'], save: 0.2, gamble: 0, invest: 0, pay: 0.05 },
  producer: {
    weight: 20,
    jobs: ['miner', 'farmer', 'fisher', 'lumberjack'],
    save: 0.3,
    gamble: 0,
    invest: 0.1,
    pay: 0.05,
  },
  saver: { weight: 15, jobs: ['courier', 'farmer'], save: 0.8, gamble: 0, invest: 0, pay: 0.02 },
  gambler: { weight: 12, jobs: ['barista', 'miner'], save: 0, gamble: 0.7, invest: 0, pay: 0.05 },
  investor: { weight: 13, jobs: ['courier', 'fisher'], save: 0.2, gamble: 0.05, invest: 0.6, pay: 0.02 },
  casual: { weight: 10, jobs: ['courier', 'farmer', 'barista'], save: 0.3, gamble: 0.1, invest: 0, pay: 0.1 },
};
const personaList = Object.entries(PERSONAS).flatMap(([name, p]) => Array(p.weight).fill(name));

const DISCORD_EPOCH = 1_420_070_400_000n;
const agents = [];
const created = BigInt(Date.now() - 400 * DAY);
for (let i = 0; i < AGENTS; i++) {
  const persona = pick(personaList);
  const id = (((created - DISCORD_EPOCH) << 22n) | BigInt(i + 1)).toString();
  await ensureUser({ id, username: `sim_${persona}_${i}` });
  await attempt('apply', () => applyJob({ userId: id, jobKey: pick(PERSONAS[persona].jobs) }));
  agents.push({
    id,
    name: `sim_${persona}_${i}`,
    persona,
    activity: persona === 'casual' ? 0.5 : 0.9,
    hours: new Set(),
  });
}
const listed = (await listCompanies(db)).filter((company) => company.listed);

/* ── Agent behaviour for one active hour ───────────────────────────────── */
async function actHour(agent, { firstHour, lastHour }) {
  const p = PERSONAS[agent.persona];
  const userId = agent.id;
  // Like the bot's interaction pipeline: every command marks the player active.
  await ensureUser({ id: userId, username: agent.name });
  if (firstHour) {
    await attempt('daily', () => claimDaily({ userId, operationId: op() }));
    await attempt('weekly', () => claimPeriodic({ userId, kind: 'weekly', operationId: op() }));
    await attempt('monthly', () => claimPeriodic({ userId, kind: 'monthly', operationId: op() }));
    await attempt('quests', () => ensureQuests(userId, { db }));
  }
  // Quick shifts until the hour's energy is used (≈ 2 per hour once regenerated).
  for (let shift = 0; shift < 3; shift++) {
    const done = await attempt('shift', () => startShift({ userId, quick: true, operationId: op() }));
    if (!done) break;
  }
  if (p.jobs.includes('miner') || agent.persona === 'producer') {
    await attempt('sell', () => sellAll({ userId, category: 'resource', operationId: op() }));
  }
  let { wallet, bank } = await getUserBalances(db, userId);
  if (wallet > 2_000n && chance(0.15)) {
    // Food keeps the energy loop going (and is a money sink).
    if (await attempt('buy_food', () => buyItem({ userId, itemKey: 'bread', qty: 2, operationId: op() }))) {
      await attempt('eat', () => useItem({ userId, itemKey: 'bread', qty: 2, operationId: op() }));
    }
  }
  if (p.gamble && chance(p.gamble)) {
    for (let round = 0; round < between(1, 4); round++) {
      ({ wallet } = await getUserBalances(db, userId));
      const bet = pct(wallet, 0.05 + rand() * 0.1);
      if (bet < 10n) break;
      const game = pick(['coinflip', 'dice', 'slots']);
      const params =
        game === 'coinflip'
          ? { side: pick(['heads', 'tails']) }
          : game === 'dice'
            ? { target: 50, over: true }
            : {};
      await attempt(`casino_${game}`, () => playInstant({ userId, game, bet, params, operationId: op() }));
    }
  }
  if (p.invest && listed.length && chance(p.invest)) {
    const company = pick(listed);
    if (chance(0.65)) {
      ({ wallet } = await getUserBalances(db, userId));
      const shares = Number(
        pct(wallet, 0.25) / BigInt(Math.max(1, Math.round(Number(company.price ?? 100)))),
      );
      if (shares > 0) {
        await attempt('stock_buy', () =>
          buyShares({ userId, ticker: company.ticker, shares, operationId: op() }),
        );
      }
    } else {
      const holdings = (await attempt('portfolio', () => portfolio(db, userId)))?.positions ?? [];
      const holding = holdings.length ? pick(holdings) : null;
      if (holding) {
        const shares = Math.max(1, Math.floor(Number(holding.shares) / 2));
        await attempt('stock_sell', () =>
          sellShares({ userId, ticker: holding.ticker, shares, operationId: op() }),
        );
      }
    }
  }
  if (p.pay && chance(p.pay)) {
    const friend = pick(agents);
    ({ wallet } = await getUserBalances(db, userId));
    const amount = pct(wallet, 0.1);
    if (friend.id !== userId && amount > 100n) {
      await attempt('pay', () =>
        sendMoney({ senderId: userId, recipientId: friend.id, amount, operationId: op() }),
      );
    }
  }
  ({ wallet, bank } = await getUserBalances(db, userId));
  if (p.save && wallet > 500n && chance(p.save)) {
    await attempt('deposit', () => deposit({ userId, amount: pct(wallet, p.save), operationId: op() }));
  } else if (bank > 0n && wallet < 200n && chance(0.3)) {
    await attempt('withdraw', () => withdraw({ userId, amount: pct(bank, 0.2), operationId: op() }));
  }
  if (lastHour) await attempt('claim_quests', () => claimQuests({ userId, operationId: op(), db }));
}

/* ── Scheduled jobs on the virtual clock ───────────────────────────────── */
const timezone = getEnv().TIMEZONE;
const start = Date.now();
const jobs = scheduler
  .listJobs()
  .filter((entry) => !SKIPPED_JOBS.test(entry.name))
  .map((entry) => {
    const cron = new Cron(entry.pattern, { timezone, paused: true });
    return { name: entry.name, cron, next: cron.nextRun(new Date(start))?.getTime() ?? Infinity };
  });
const jobRuns = new Map();

async function runDueJobs(now) {
  for (const entry of jobs) {
    if (entry.next > now) continue;
    while (entry.next <= now) entry.next = entry.cron.nextRun(new Date(entry.next))?.getTime() ?? Infinity;
    const result = await scheduler.runJob(entry.name);
    if (result?.error)
      errors.set(
        `job ${entry.name}: ${result.error.slice(0, 60)}`,
        (errors.get(`job ${entry.name}: ${result.error.slice(0, 60)}`) ?? 0) + 1,
      );
    jobRuns.set(entry.name, (jobRuns.get(entry.name) ?? 0) + 1);
  }
}

/* ── Metrics ───────────────────────────────────────────────────────────── */
const fmt = (value) => {
  const n = Number(value);
  if (Math.abs(n) >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (Math.abs(n) >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(Math.round(n));
};
const median = (list) => {
  if (!list.length) return 0;
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

async function dayMetrics(day) {
  await refreshActiveNetWorths(db, { hours: 48 });
  const gini = await monetary.computeGini(db);
  const state = await monetary.getMonetaryState(db, { fresh: true });
  const rows = (await db.execute(sql`SELECT id, net_worth, level FROM ${users} WHERE username LIKE 'sim\_%'`))
    .rows;
  const byId = new Map(rows.map((row) => [row.id, row]));
  const personas = {};
  for (const name of Object.keys(PERSONAS)) {
    const worths = agents
      .filter((a) => a.persona === name)
      .map((a) => Number(byId.get(a.id)?.net_worth ?? 0));
    personas[name] = median(worths);
  }
  return {
    day,
    supply: Number(state.totalSupply),
    treasury: Number(state.treasury),
    reserve: state.reserve,
    cpi: state.cpi,
    rate: state.policyRate,
    confidence: state.confidence,
    phase: state.phase,
    gini,
    medianLevel: median(rows.map((row) => Number(row.level))),
    personas,
  };
}

/* ── Main loop ─────────────────────────────────────────────────────────── */
const days = [];
console.log(`▶ ${AGENTS} agents · ${DAYS} days · step ${STEP / 60_000} min · ${jobs.length} scheduled jobs`);
days.push(await dayMetrics(0));
const header = 'day  supply    treasury reserve  CPI     rate%   conf  phase       gini   lvl';
console.log(header);
const line = (m) =>
  `${String(m.day).padStart(3)}  ${fmt(m.supply).padEnd(9)} ${fmt(m.treasury).padEnd(8)} ${(m.reserve * 100).toFixed(1).padStart(5)}%  ${m.cpi.toFixed(2).padEnd(7)} ${Number(m.rate).toFixed(3).padEnd(7)} ${Number(m.confidence).toFixed(0).padStart(4)}  ${String(m.phase).padEnd(10)}  ${Number(m.gini ?? 0).toFixed(3)}  ${m.medianLevel}`;
console.log(line(days[0]));

const started = performance.now();
for (let day = 1; day <= DAYS; day++) {
  for (const agent of agents) {
    agent.hours = new Set();
    if (!chance(agent.activity)) continue;
    const count = between(2, 6);
    while (agent.hours.size < count) agent.hours.add(between(8, 23));
  }
  if (args.mint && day === Number(args['mint-day'])) {
    await setTime(start + (day - 1) * DAY);
    const state = await monetary.getMonetaryState(db, { fresh: true });
    const amount = pct(BigInt(state.totalSupply), Number(args.mint) / 100);
    await monetary.mint({ amount, reason: 'simulated print', source: 'sim' });
    console.log(`  ↳ day ${day}: printed ${fmt(amount)} (${args.mint}% of supply)`);
  }
  for (let t = start + (day - 1) * DAY; t < start + day * DAY; t += STEP) {
    await setTime(t);
    await runDueJobs(t);
    await monetary.refreshMonetary(db);
    const hour = Math.floor((t - start - (day - 1) * DAY) / HOUR);
    const hourStart = (t - start) % HOUR < STEP;
    if (!hourStart) continue;
    const active = agents.filter((agent) => agent.hours.has(hour));
    await inParallel(active, (agent) => {
      const hours = [...agent.hours];
      return actHour(agent, {
        firstHour: hour === Math.min(...hours),
        lastHour: hour === Math.max(...hours),
      });
    });
  }
  const metrics = await dayMetrics(day);
  days.push(metrics);
  console.log(line(metrics));
}

/* ── Verdict ───────────────────────────────────────────────────────────── */
const audit = await auditLedger(db);
const last = days.at(-1);
const minReserve = Math.min(...days.map((d) => d.reserve));
const checks = {
  ledger: audit.ok,
  treasuryNotDepleted: minReserve > 0.2,
  cpiReasonable: last.cpi > 80 && last.cpi < 150,
};
const report = {
  config: {
    agents: AGENTS,
    days: DAYS,
    stepMinutes: STEP / 60_000,
    seed: Number(args.seed),
    mint: args.mint ? { percent: Number(args.mint), day: Number(args['mint-day']) } : null,
  },
  runtimeSeconds: Math.round((performance.now() - started) / 1000),
  checks,
  audit: Object.fromEntries(
    Object.entries(audit).map(([k, v]) => [k, typeof v === 'bigint' ? v.toString() : v]),
  ),
  days,
  actions: Object.fromEntries([...actions].sort((a, b) => b[1] - a[1])),
  errors: Object.fromEntries([...errors].sort((a, b) => b[1] - a[1])),
  jobRuns: Object.fromEntries(jobRuns),
};
writeFileSync(args.out, JSON.stringify(report, null, 2));

console.log('\nMedian net worth by persona (last day):');
for (const [name, value] of Object.entries(last.personas)) console.log(`  ${name.padEnd(9)} ${fmt(value)}`);
console.log(
  '\nTop actions:',
  Object.entries(report.actions)
    .slice(0, 10)
    .map(([k, v]) => `${k}=${v}`)
    .join(' '),
);
console.log('Top errors: ');
for (const [key, count] of Object.entries(report.errors).slice(0, 12))
  console.log(`  ${String(count).padStart(6)}  ${key}`);
console.log(`\n${audit.ok ? '✔' : '✖'} ledger ${audit.ok ? 'balanced' : `off by ${audit.difference}`}`);
for (const [name, ok] of Object.entries(checks)) console.log(`${ok ? '✔' : '✖'} ${name}`);
console.log(`report → ${args.out} (${report.runtimeSeconds}s)`);
await closeDb();
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
