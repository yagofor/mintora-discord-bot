import { getEnv } from '@mintora/config';
import { audit, createLogger } from '@mintora/core';
import { getDb, jobRuns } from '@mintora/db';
import { Cron } from 'croner';
import { sql } from 'drizzle-orm';

const log = createLogger('scheduler');
const jobs = new Map();

/**
 * Registers a recurring job.
 * @param {string} name
 * @param {string} pattern cron pattern (seconds optional) in the configured TIMEZONE
 * @param {() => Promise<any>} handler
 */
export function job(name, pattern, handler, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (jobs.has(name)) throw new Error(`Duplicate job ${name}`);
  jobs.set(name, { name, pattern, handler, timeoutMs, cron: null, running: false, startedAt: 0 });
}

/** A run that never settles must not block its job forever. */
const DEFAULT_TIMEOUT_MS = 10 * 60_000;

function withTimeout(promise, ms, name) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Job ${name} timed out after ${Math.round(ms / 1000)}s`)), ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function record(name, durationMs, error) {
  const db = getDb();
  await db
    .insert(jobRuns)
    .values({
      name,
      lastRunAt: new Date(),
      lastDurationMs: durationMs,
      lastError: error ? String(error.message ?? error).slice(0, 1000) : null,
      runs: 1,
      failures: error ? 1 : 0,
    })
    .onConflictDoUpdate({
      target: jobRuns.name,
      set: {
        lastRunAt: new Date(),
        lastDurationMs: durationMs,
        lastError: error ? String(error.message ?? error).slice(0, 1000) : null,
        runs: sql`${jobRuns.runs} + 1`,
        failures: error ? sql`${jobRuns.failures} + 1` : jobRuns.failures,
      },
    })
    .catch(() => {});
}

/** Runs a job now (also used by `pnpm worker:run <job>` and the panel). */
export async function runJob(name) {
  const entry = jobs.get(name);
  if (!entry) throw new Error(`Unknown job ${name}`);
  if (entry.running) {
    // Used to return silently: a hung monetary tick skipped every later hour
    // without a single log line.
    const runningFor = Date.now() - entry.startedAt;
    log.warn({ job: name, runningForMs: runningFor }, 'job skipped: previous run still in progress');
    await record(
      name,
      0,
      new Error(`skipped: previous run still in progress for ${Math.round(runningFor / 1000)}s`),
    );
    return { skipped: true };
  }
  entry.running = true;
  const started = Date.now();
  entry.startedAt = started;
  try {
    const result = await withTimeout(Promise.resolve().then(entry.handler), entry.timeoutMs, name);
    await record(name, Date.now() - started, null);
    if (result !== undefined) log.debug({ job: name, result }, 'job finished');
    return result;
  } catch (error) {
    log.error({ err: error, job: name }, 'job failed');
    await record(name, Date.now() - started, error);
    await audit.logError(null, { source: `worker:${name}`, error });
    return { error: error.message };
  } finally {
    entry.running = false;
  }
}

export function startScheduler() {
  const timezone = getEnv().TIMEZONE;
  for (const entry of jobs.values()) {
    entry.cron = new Cron(entry.pattern, { timezone, protect: true, name: entry.name }, () =>
      runJob(entry.name),
    );
  }
  log.info({ jobs: jobs.size, timezone }, 'scheduler started');
}

export function stopScheduler() {
  for (const entry of jobs.values()) entry.cron?.stop();
}

export const listJobs = () =>
  [...jobs.values()].map((entry) => ({
    name: entry.name,
    pattern: entry.pattern,
    next: entry.cron?.nextRun() ?? null,
  }));
