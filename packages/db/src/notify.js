import { getEnv } from '@mintora/config';
import { sql } from 'drizzle-orm';
import pg from 'pg';

/** Postgres NOTIFY channels shared by bot, worker and panel. */
export const CHANNELS = Object.freeze({
  settings: 'mintora_settings',
  bans: 'mintora_bans',
  transactions: 'mintora_tx',
  commands: 'mintora_cmd',
  economy: 'mintora_economy',
});

/**
 * Sends a NOTIFY with a JSON payload (max ~8KB).
 * @param {import('drizzle-orm/node-postgres').NodePgDatabase} db
 */
export async function notify(db, channel, payload = {}) {
  await db.execute(sql`SELECT pg_notify(${channel}, ${JSON.stringify(payload)})`);
}

/**
 * Subscribes to one or more channels with automatic reconnects.
 * @param {string[]} channels
 * @param {(channel: string, payload: any) => void} handler
 * @returns {Promise<() => Promise<void>>} unsubscribe
 */
export async function listen(channels, handler, { connectionString } = {}) {
  let client;
  let closed = false;
  let retryTimer;

  const connect = async () => {
    client = new pg.Client({ connectionString: connectionString ?? getEnv().DATABASE_URL });
    client.on('notification', (message) => {
      let payload = message.payload;
      try {
        payload = JSON.parse(message.payload ?? '{}');
      } catch {}
      try {
        handler(message.channel, payload);
      } catch (error) {
        console.error('[db] listen handler error', error);
      }
    });
    client.on('error', () => scheduleReconnect());
    client.on('end', () => scheduleReconnect());
    await client.connect();
    for (const channel of channels) await client.query(`LISTEN ${pg.escapeIdentifier(channel)}`);
  };

  const scheduleReconnect = () => {
    if (closed || retryTimer) return;
    retryTimer = setTimeout(async () => {
      retryTimer = undefined;
      try {
        await client?.end().catch(() => {});
        await connect();
      } catch {
        scheduleReconnect();
      }
    }, 3_000);
  };

  await connect();
  return async () => {
    closed = true;
    clearTimeout(retryTimer);
    await client?.end().catch(() => {});
  };
}
