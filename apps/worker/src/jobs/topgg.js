import { getEnv } from '@mintora/config';
import { votes } from '@mintora/core';
import { getDb } from '@mintora/core/db.js';
import { shardStatus } from '@mintora/db';
import { gt } from 'drizzle-orm';
import { job } from '../scheduler.js';

/**
 * Posts the server and shard count to top.gg every 30 minutes (well inside
 * its rate limits). Counts come from the shards' heartbeat rows; shards that
 * have not reported for 15 minutes are left out.
 */
export async function postTopggStats({ db = getDb() } = {}) {
  if (!getEnv().TOPGG_TOKEN) return { skipped: 'no-token' };
  const rows = await db
    .select()
    .from(shardStatus)
    .where(gt(shardStatus.updatedAt, new Date(Date.now() - 15 * 60_000)));
  if (!rows.length) return { skipped: 'no-shards' };
  const serverCount = rows.reduce((sum, row) => sum + row.guilds, 0);
  return votes.postTopggMetrics({ serverCount, shardCount: rows.length });
}

job('topgg-stats', '*/30 * * * *', async () => postTopggStats());
