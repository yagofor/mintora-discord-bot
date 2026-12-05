import { commandLogs, errorLogs } from '@mintora/db';
import { lt } from 'drizzle-orm';
import { getDb } from '../db.js';
import { jsonSafe } from '../util/money.js';

/** Buffered command usage logging (one batched INSERT every few seconds). */
const buffer = [];
let timer;

export function logCommand(entry) {
  buffer.push({
    userId: String(entry.userId),
    guildId: entry.guildId ?? null,
    command: String(entry.command).slice(0, 100),
    options: jsonSafe(entry.options ?? {}),
    success: entry.success ?? true,
    error: entry.error ? String(entry.error).slice(0, 500) : null,
    latencyMs: entry.latencyMs ?? null,
    shardId: entry.shardId ?? null,
  });
  if (buffer.length >= 250) flushCommandLogs().catch(() => {});
}

export async function flushCommandLogs(db = getDb()) {
  if (!buffer.length) return 0;
  const batch = buffer.splice(0, buffer.length);
  try {
    await db.insert(commandLogs).values(batch);
  } catch {
    // dropping analytics is acceptable; never crash the bot for logging
  }
  return batch.length;
}

export function startCommandLogFlusher(intervalMs = 3_000) {
  if (timer) return;
  timer = setInterval(() => flushCommandLogs().catch(() => {}), intervalMs);
  timer.unref?.();
}

/** Retention cleanup (worker, daily). */
export async function purgeLogs({ commandDays = 30, errorDays = 30 } = {}, db = getDb()) {
  const commandCutoff = new Date(Date.now() - commandDays * 86_400_000);
  const errorCutoff = new Date(Date.now() - errorDays * 86_400_000);
  await db.delete(commandLogs).where(lt(commandLogs.createdAt, commandCutoff));
  await db.delete(errorLogs).where(lt(errorLogs.createdAt, errorCutoff));
}
