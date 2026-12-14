import { leaderboardCache } from '@mintora/db';
import { eq, sql } from 'drizzle-orm';
import { getDb, rows } from '../db.js';
import { currentSeason } from '../progression/season.js';
import { weekKey } from '../util/time.js';

/**
 * Leaderboards. Global boards are computed by the worker every few minutes
 * and cached; server boards are live and only contain people who used the
 * bot in that server (`guild_users`, no member intent needed). Players who
 * chose to hide and banned players never appear.
 */

export const BOARDS = Object.freeze([
  'networth',
  'wallet',
  'level',
  'weekly',
  'streak',
  'season',
  'achievements',
  'casino',
  'portfolio',
]);
export const BOARD_ICONS = Object.freeze({
  networth: '💎',
  wallet: '👛',
  level: '⭐',
  weekly: '📅',
  streak: '🔥',
  season: '🎆',
  achievements: '🏆',
  casino: '🎰',
  portfolio: '📈',
});
export const PAGE_SIZE = 10;
export const CACHE_SIZE = 100;

/** SQL expression (value) and extra columns per board. */
async function boardSource(board, db) {
  switch (board) {
    case 'networth':
      return { value: sql`u.net_worth` };
    case 'wallet':
      return {
        value: sql`COALESCE(a.balance, 0)`,
        join: sql`LEFT JOIN accounts a ON a.owner_type = 'user' AND a.owner_id = u.id AND a.kind = 'wallet'`,
      };
    case 'level':
      return {
        value: sql`u.level`,
        order: sql`u.prestige DESC, u.level DESC, u.xp DESC`,
        extra: sql`, u.prestige AS prestige`,
      };
    case 'weekly':
      return { value: sql`CASE WHEN u.week_key = ${weekKey()} THEN u.weekly_earned ELSE 0 END` };
    case 'streak':
      return {
        value: sql`CASE WHEN u.last_daily_at > now() - interval '48 hours' THEN u.daily_streak ELSE 0 END`,
      };
    case 'season': {
      const season = await currentSeason(db);
      return {
        value: sql`COALESCE(sp.xp, 0)`,
        join: sql`LEFT JOIN season_progress sp ON sp.user_id = u.id AND sp.season_id = ${season?.id ?? -1}`,
      };
    }
    case 'achievements':
      return {
        value: sql`COALESCE(ach.total, 0)`,
        join: sql`LEFT JOIN (SELECT user_id, SUM(tier) AS total FROM user_achievements GROUP BY user_id) ach ON ach.user_id = u.id`,
      };
    case 'casino':
      return {
        value: sql`COALESCE(cs.net, 0)`,
        join: sql`LEFT JOIN (
          SELECT user_id, SUM(CASE WHEN stat = 'casino_profit' THEN value ELSE -value END) AS net
          FROM user_stats WHERE stat IN ('casino_profit', 'casino_loss') GROUP BY user_id
        ) cs ON cs.user_id = u.id`,
      };
    case 'portfolio':
      return {
        value: sql`COALESCE(pf.value, 0)`,
        join: sql`LEFT JOIN (
          SELECT h.user_id, SUM(h.shares * c.price)::bigint AS value
          FROM stock_holdings h JOIN companies c ON c.ticker = h.ticker WHERE h.shares > 0 GROUP BY h.user_id
        ) pf ON pf.user_id = u.id`,
      };
    default:
      throw new Error(`Unknown leaderboard ${board}`);
  }
}

const visible = sql`
  COALESCE(u.settings->>'hideLeaderboard', 'false') <> 'true'
  AND NOT EXISTS (
    SELECT 1 FROM bans b WHERE b.user_id = u.id AND b.active AND (b.expires_at IS NULL OR b.expires_at > now())
  )`;

/** Ranked rows of a board (optionally restricted to one server). */
export async function computeBoard(
  board,
  { db = getDb(), guildId = null, limit = CACHE_SIZE, offset = 0 } = {},
) {
  const source = await boardSource(board, db);
  const scope = guildId
    ? sql`JOIN guild_users g ON g.user_id = u.id AND g.guild_id = ${String(guildId)}`
    : sql``;
  const order = source.order ?? sql`value DESC`;
  const result = await rows(
    db,
    sql`SELECT u.id AS user_id, COALESCE(u.display_name, u.username) AS name, ${source.value} AS value ${source.extra ?? sql``}
        FROM users u ${scope} ${source.join ?? sql``}
        WHERE ${visible} AND ${source.value} > 0
        ORDER BY ${order}, u.id
        LIMIT ${limit} OFFSET ${offset}`,
  );
  return result.map((row, index) => ({
    rank: offset + index + 1,
    userId: row.user_id,
    name: row.name,
    value: String(row.value),
    prestige: row.prestige !== undefined ? Number(row.prestige) : undefined,
  }));
}

/** Position of one user on a board (null when not ranked). */
export async function rankOf(board, userId, { db = getDb(), guildId = null } = {}) {
  const source = await boardSource(board, db);
  const scope = guildId
    ? sql`JOIN guild_users g ON g.user_id = u.id AND g.guild_id = ${String(guildId)}`
    : sql``;
  const [mine] = await rows(
    db,
    sql`SELECT ${source.value} AS value, u.prestige, u.level, u.xp FROM users u ${source.join ?? sql``} WHERE u.id = ${String(userId)} AND ${visible}`,
  );
  if (!mine || !(Number(mine.value) > 0)) return null;
  const better =
    board === 'level'
      ? sql`(u.prestige, u.level, u.xp) > (${mine.prestige}, ${mine.level}, ${mine.xp})`
      : sql`${source.value} > ${mine.value}`;
  const [row] = await rows(
    db,
    sql`SELECT COUNT(*)::int AS ahead FROM users u ${scope} ${source.join ?? sql``} WHERE ${visible} AND ${source.value} > 0 AND ${better}`,
  );
  return { rank: Number(row.ahead) + 1, value: String(mine.value) };
}

/** Worker: refreshes every global board cache. */
export async function refreshLeaderboards({ db = getDb() } = {}) {
  for (const board of BOARDS) {
    const entries = await computeBoard(board, { db });
    await db
      .insert(leaderboardCache)
      .values({ board: `global:${board}`, data: { entries }, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: leaderboardCache.board,
        set: { data: { entries }, updatedAt: new Date() },
      });
  }
  return BOARDS.length;
}

/**
 * One page of a board. Global pages come from the cache (computed on demand
 * the first time), server pages are live.
 */
export async function leaderboardPage(
  board,
  { scope = 'global', guildId = null, page = 1, db = getDb() } = {},
) {
  if (!BOARDS.includes(board)) throw new Error(`Unknown leaderboard ${board}`);
  const offset = (Math.max(1, page) - 1) * PAGE_SIZE;
  if (scope === 'server' && guildId) {
    const entries = await computeBoard(board, { db, guildId, limit: PAGE_SIZE, offset });
    // count only ranked players (value > 0) so the last pages are never empty
    const source = await boardSource(board, db);
    const [{ total }] = await rows(
      db,
      sql`SELECT COUNT(*)::int AS total FROM users u
          JOIN guild_users g ON g.user_id = u.id AND g.guild_id = ${String(guildId)} ${source.join ?? sql``}
          WHERE ${visible} AND ${source.value} > 0`,
    );
    return {
      entries,
      pages: Math.max(1, Math.min(10, Math.ceil(Number(total) / PAGE_SIZE))),
      updatedAt: new Date(),
    };
  }
  const [cache] = await db
    .select()
    .from(leaderboardCache)
    .where(eq(leaderboardCache.board, `global:${board}`));
  let entries = cache?.data?.entries;
  let updatedAt = cache?.updatedAt ?? new Date();
  if (!entries) {
    entries = await computeBoard(board, { db });
    updatedAt = new Date();
  }
  return {
    entries: entries.slice(offset, offset + PAGE_SIZE),
    pages: Math.max(1, Math.ceil(entries.length / PAGE_SIZE)),
    updatedAt,
  };
}
