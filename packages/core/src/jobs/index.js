import { inventory, userJobs, users, worldState } from '@mintora/db';
import { and, eq, sql } from 'drizzle-orm';
import {
  JOB_MAP,
  QUICK_SHIFT_SCORE,
  RANK_MULTIPLIER,
  RANK_XP,
  rankFor,
  SWITCH_COOLDOWN_MS,
  scoreMultiplier,
} from '../content/jobs.js';
import { useCooldown } from '../cooldowns/index.js';
import { getDb, withTx } from '../db.js';
import { EFFECTS, effectMultiplier } from '../effects/index.js';
import { AppError } from '../errors.js';
import { payIncome } from '../income/index.js';
import { addItem, getInventory, getItem } from '../items/index.js';
import { claimOperation } from '../ledger/index.js';
import { createGame, GAMES, playGame, scoreGame } from '../minigames/index.js';
import { recordActivity, wage } from '../monetary/index.js';
import { addXp, boostMultiplier } from '../progression/levels.js';
import { incStat, maxStat } from '../progression/stats.js';
import { createSession, requireActiveSession, updateSession } from '../sessions/index.js';
import { isJailed, lockUser, spendEnergy } from '../users/index.js';
import { createRng, weightedPick } from '../util/random.js';

export { JOB_MAP, JOBS, RANK_XP } from '../content/jobs.js';

const SHIFT_TTL = 3 * 60_000;
const GOLD_GRAMS_PER_ORE = 3;

export async function jobProgress(executor, userId, jobKey) {
  const db = executor ?? getDb();
  const [row] = await db
    .select()
    .from(userJobs)
    .where(and(eq(userJobs.userId, String(userId)), eq(userJobs.jobKey, jobKey)));
  return (
    row ?? { userId: String(userId), jobKey, rank: 0, xp: 0, shifts: 0, totalEarned: 0n, lastShiftAt: null }
  );
}

export async function allJobProgress(executor, userId) {
  const db = executor ?? getDb();
  const rows = await db
    .select()
    .from(userJobs)
    .where(eq(userJobs.userId, String(userId)));
  return new Map(rows.map((row) => [row.jobKey, row]));
}

/** Requirement check for a job (level + diploma). */
export function jobRequirements(user, job, ownedKeys) {
  const level = (user.prestige ?? 0) > 0 || user.level >= job.level;
  const diploma = !job.diploma || ownedKeys.has(job.diploma);
  return { ok: level && diploma, level, diploma };
}

/** Best usable tool of a type the user owns (highest tier with durability left). */
export async function bestTool(executor, userId, toolType) {
  const rows = await getInventory(executor, userId);
  let best = null;
  for (const row of rows) {
    const item = getItem(row.itemKey);
    if (item?.data?.tool !== toolType) continue;
    if (row.durability !== null && row.durability <= 0) continue;
    if (!best || item.data.tier > best.item.data.tier) best = { row, item };
  }
  return best;
}

/** Best vehicle: work bonus per job and energy saving. */
export async function vehicleBonus(executor, userId, jobKey) {
  const rows = await getInventory(executor, userId);
  let bonus = 0;
  let energySave = 0;
  for (const row of rows) {
    const item = getItem(row.itemKey);
    if (item?.category !== 'vehicle') continue;
    bonus = Math.max(bonus, item.data.workBonus?.[jobKey] ?? 0);
    energySave = Math.max(energySave, item.data.energySave ?? 0);
  }
  return { bonus, energySave };
}

export async function applyJob({ userId, jobKey }) {
  const job = JOB_MAP.get(jobKey);
  if (!job) throw new AppError('work:errors.unknown_job');
  return getDb().transaction(async (tx) => {
    const user = await lockUser(tx, userId);
    if (user.jobKey === jobKey) throw new AppError('work:errors.already_employed');
    const owned = new Set((await getInventory(tx, user.id)).map((row) => row.itemKey));
    const requirements = jobRequirements(user, job, owned);
    if (!requirements.level)
      throw new AppError('common:level_locked', { level: job.level, current: user.level });
    if (!requirements.diploma) throw new AppError('work:errors.diploma_required', { item: job.diploma });
    if (user.jobKey) await useCooldown(tx, user.id, 'job_switch', SWITCH_COOLDOWN_MS);
    await tx.update(users).set({ jobKey }).where(eq(users.id, user.id));
    await tx.insert(userJobs).values({ userId: user.id, jobKey }).onConflictDoNothing();
    let starterTool = null;
    if (job.tool && !(await bestTool(tx, user.id, job.tool)) && !user.flags?.starterTools?.[job.tool]) {
      starterTool = `${job.tool}_t1`;
      await addItem(tx, user.id, starterTool, 1);
      await tx
        .update(users)
        .set({
          flags: sql`jsonb_set(${users.flags}, '{starterTools}', COALESCE(${users.flags}->'starterTools', '{}'::jsonb) || ${JSON.stringify({ [job.tool]: true })}::jsonb)`,
        })
        .where(eq(users.id, user.id));
    }
    return { job, starterTool };
  });
}

export async function quitJob({ userId }) {
  const db = getDb();
  await db
    .update(users)
    .set({ jobKey: null })
    .where(eq(users.id, String(userId)));
}

/** Energy cost of a shift after vehicle savings. */
async function shiftEnergy(executor, user, job) {
  const { energySave } = await vehicleBonus(executor, user.id, job.key);
  return Math.max(1, Math.ceil(job.energy * (1 - energySave)));
}

/**
 * Starts a shift: spends energy and creates the mini-game session, or
 * completes immediately for a quick shift.
 */
export async function startShift({ userId, quick = false, operationId, guildId, channelId }) {
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'shift', userId);
    const user = await lockUser(tx, userId);
    if (!user.jobKey) throw new AppError('work:errors.no_job');
    if (isJailed(user)) throw new AppError('errors:jailed', { until: user.jailedUntil });
    const job = JOB_MAP.get(user.jobKey);
    let tool = null;
    if (job.tool) {
      const found = await bestTool(tx, user.id, job.tool);
      if (!found) throw new AppError('work:errors.no_tool', { tool: `${job.tool}_t1` });
      tool = {
        id: found.row.id,
        key: found.item.key,
        tier: found.item.data.tier,
        yield: found.item.data.yield,
        luck: found.item.data.luck,
        durability: found.row.durability,
      };
    }
    const energy = await shiftEnergy(tx, user, job);
    await spendEnergy(tx, user.id, energy);
    const progress = await jobProgress(tx, user.id, job.key);
    if (quick) {
      const result = await completeShift(tx, {
        user,
        job,
        progress,
        score: QUICK_SHIFT_SCORE,
        tool,
        guildId,
        quick: true,
      });
      return { quick: true, result, job, energy };
    }
    const luck = (tool?.luck ?? 0) * boostMultiplier(user, 'luck');
    const game = createGame(job.minigame, {
      rank: progress.rank,
      loot: job.loot,
      picks: 6 + (tool?.tier ?? 1),
      luck,
    });
    const session = await createSession(tx, {
      userId: user.id,
      kind: 'work',
      state: {
        job: job.key,
        game: game.key,
        seed: game.seed,
        state: game.state,
        tool,
        energy,
        rank: progress.rank,
      },
      ttlMs: SHIFT_TTL,
      guildId,
      channelId,
    });
    return { quick: false, session, job, energy };
  });
}

/** Applies a mini-game action; completes the shift when the game ends. */
export async function playShift({ userId, sessionId, action, now = Date.now(), guildId }) {
  return getDb().transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, { forUpdate: true, userId, kind: 'work' });
    const data = session.state;
    const { state, done } = playGame(data.game, data.state, action, now);
    const nextData = { ...data, state };
    if (!done) {
      const updated = await updateSession(tx, session.id, { state: nextData });
      return { done: false, session: updated };
    }
    const user = await lockUser(tx, userId);
    const job = JOB_MAP.get(data.job);
    const progress = await jobProgress(tx, user.id, job.key);
    const score = scoreGame(data.game, state, now);
    const haul = data.game === 'minegrid' ? GAMES.minegrid.haul(state) : null;
    const result = await completeShift(tx, {
      user,
      job,
      progress,
      score,
      tool: data.tool,
      guildId,
      haul,
      seed: data.seed,
    });
    const closed = await updateSession(tx, session.id, {
      state: { ...nextData, result: serializeResult(result) },
      status: 'settled',
    });
    return { done: true, session: closed, result };
  });
}

function serializeResult(result) {
  return JSON.parse(
    JSON.stringify(result, (_key, value) => (typeof value === 'bigint' ? value.toString() : value)),
  );
}

/** Rolls production loot (respecting the finite underground gold reserve). */
async function rollLoot(_tx, { job, rank, tool, score, user, seed }) {
  const rng = createRng(seed ?? Date.now());
  const luck = (tool?.luck ?? 0) * boostMultiplier(user, 'luck');
  const goldRush = effectMultiplier(EFFECTS.GOLD_RUSH);
  const table = job.loot.filter((entry) => entry[4] <= rank);
  const rolls = Math.max(1, Math.round(job.rolls * (tool?.yield ?? 1) * scoreMultiplier(score)));
  const found = {};
  for (let i = 0; i < rolls; i++) {
    const entry = weightedPick(
      table,
      (e) => e[1] * (e[1] < 5 ? 1 + luck * 4 : 1) * (getItem(e[0])?.data?.gold ? goldRush : 1),
      rng,
    );
    const qty = entry[2] + Math.floor(rng() * (entry[3] - entry[2] + 1));
    found[entry[0]] = (found[entry[0]] ?? 0) + qty;
  }
  return found;
}

/** Reserves underground gold for mined gold ore; replaces it with stone when the reserve is empty. */
async function reserveGold(tx, found) {
  const ore = found.gold_ore ?? 0;
  if (!ore) return found;
  const grams = ore * GOLD_GRAMS_PER_ORE;
  const [row] = await tx
    .update(worldState)
    .set({
      value: sql`jsonb_set(jsonb_set(${worldState.value}, '{underground}', to_jsonb((${worldState.value}->>'underground')::int - ${grams})), '{mined}', to_jsonb(COALESCE((${worldState.value}->>'mined')::int, 0) + ${grams}))`,
      updatedAt: new Date(),
    })
    .where(and(eq(worldState.key, 'gold'), sql`(${worldState.value}->>'underground')::int >= ${grams}`))
    .returning();
  if (row) return found;
  const { gold_ore: _gold, ...rest } = found;
  return { ...rest, stone: (rest.stone ?? 0) + ore * 2 };
}

async function wearTool(tx, user, tool, uses = 1) {
  if (!tool?.id) return { broken: false, durability: null };
  const [row] = await tx
    .update(inventory)
    .set({ durability: sql`GREATEST(0, COALESCE(${inventory.durability}, 0) - ${uses})` })
    .where(and(eq(inventory.id, tool.id), eq(inventory.userId, user.id)))
    .returning({ durability: inventory.durability });
  if (!row) return { broken: false, durability: null };
  if (row.durability <= 0) {
    await tx.delete(inventory).where(eq(inventory.id, tool.id));
    return { broken: true, durability: 0 };
  }
  return { broken: false, durability: row.durability };
}

/**
 * Pays the shift: salary (service jobs) or resources (production jobs),
 * job XP / rank, player XP, stats and economic activity.
 */
export async function completeShift(
  tx,
  { user, job, progress, score, tool, guildId, haul = null, quick = false, seed },
) {
  return withTx(tx, async (trx) => {
    const rank = progress.rank ?? 0;
    const result = {
      job: job.key,
      score,
      quick,
      gross: 0n,
      tax: 0n,
      net: 0n,
      items: {},
      rank,
      rankUp: false,
    };
    if (job.type === 'service' || job.type === 'trade') {
      const { bonus } = await vehicleBonus(trx, user.id, job.key);
      const multiplier =
        scoreMultiplier(score) *
        (1 + bonus) *
        boostMultiplier(user, 'work') *
        (1 + 0.03 * Math.min(user.prestige ?? 0, 10));
      const gross = wage(job.pay * RANK_MULTIPLIER[rank] * multiplier);
      const paid = await payIncome(trx, {
        user,
        gross,
        type: 'work',
        meta: { job: job.key, score: Math.round(score * 100) },
        guildId,
      });
      Object.assign(result, {
        gross: paid.gross,
        tax: paid.tax,
        net: paid.net,
        capped: paid.capped,
        deductions: paid.deductions.map((d) => ({ kind: d.kind, amount: d.amount })),
      });
    } else {
      let found = haul
        ? Object.fromEntries(
            Object.entries(haul).map(([key, qty]) => [
              key,
              Math.max(1, Math.round(qty * (tool?.yield ?? 1))),
            ]),
          )
        : await rollLoot(trx, { job, rank, tool, score, user, seed });
      found = await reserveGold(trx, found);
      for (const [key, qty] of Object.entries(found)) if (qty > 0) await addItem(trx, user.id, key, qty);
      result.items = found;
      const wear = await wearTool(trx, user, tool, 1);
      result.toolBroken = wear.broken;
      result.toolDurability = wear.durability;
      const value = Object.entries(found).reduce(
        (sum, [key, qty]) => sum + Number(getItem(key)?.sellValue ?? 0) * qty,
        0,
      );
      await recordActivity(trx, { sector: job.sector, output: value / 10 });
    }

    const jobXp = 10 + Math.round(20 * score);
    const newXp = (progress.xp ?? 0) + jobXp;
    const newRank = rankFor(newXp);
    result.jobXp = jobXp;
    result.rankUp = newRank > rank;
    result.rank = newRank;
    result.nextRankXp = RANK_XP[newRank + 1] ?? null;
    result.rankXp = newXp;
    await trx
      .insert(userJobs)
      .values({
        userId: user.id,
        jobKey: job.key,
        xp: newXp,
        rank: newRank,
        shifts: 1,
        totalEarned: result.net,
        lastShiftAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [userJobs.userId, userJobs.jobKey],
        set: {
          xp: newXp,
          rank: newRank,
          shifts: sql`${userJobs.shifts} + 1`,
          totalEarned: sql`${userJobs.totalEarned} + ${result.net}`,
          lastShiftAt: new Date(),
        },
      });
    await incStat(trx, user.id, 'shifts', 1);
    await incStat(trx, user.id, `shifts_${job.key}`, 1);
    if (result.net > 0n) await incStat(trx, user.id, 'earned_work', Number(result.net));
    await maxStat(trx, user.id, 'best_rank', newRank);
    if (score >= 0.95 && !quick) await incStat(trx, user.id, 'perfect_shifts', 1);
    await recordActivity(trx, { sector: job.sector, output: 10 * (0.5 + score) });
    result.xp = await addXp(trx, user.id, 15 + Math.round(25 * score), { source: 'work' });
    return result;
  });
}
