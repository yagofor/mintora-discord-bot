import { users } from '@mintora/db';
import { eq } from 'drizzle-orm';
import { getCooldown, setCooldown, useCooldown } from '../cooldowns/index.js';
import { getDb } from '../db.js';
import { claimInsurance } from '../economy/insurance.js';
import { AppError, ValidationError } from '../errors.js';
import { affordable } from '../income/index.js';
import { countItem, removeItem } from '../items/index.js';
import { claimOperation, getUserBalances, post, sys, wallet } from '../ledger/index.js';
import { price, reward } from '../monetary/index.js';
import { notify } from '../ports/notifier.js';
import { addXp, boostMultiplier, isUnlocked } from '../progression/levels.js';
import { incStat } from '../progression/stats.js';
import { createSession, requireActiveSession, updateSession } from '../sessions/index.js';
import { energyOf, isJailed, lockUser, spendEnergy, userLocale } from '../users/index.js';
import { mulRate } from '../util/money.js';
import { randInt, random } from '../util/random.js';

/**
 * Crime: solo crimes paid by "the city" (treasury), robberies between players
 * who disabled passive mode, and co-op heists on the central bank vault.
 */

export const CRIMES = Object.freeze([
  {
    key: 'pickpocket',
    emoji: '👛',
    level: 10,
    chance: 0.7,
    reward: [120, 380],
    fine: 250,
    jail: 5,
    energy: 5,
  },
  {
    key: 'shoplift',
    emoji: '🛒',
    level: 10,
    chance: 0.6,
    reward: [300, 800],
    fine: 450,
    jail: 10,
    energy: 6,
  },
  {
    key: 'hack',
    emoji: '💻',
    level: 15,
    chance: 0.45,
    reward: [800, 2_000],
    fine: 1_100,
    jail: 20,
    energy: 8,
  },
  {
    key: 'carjack',
    emoji: '🚗',
    level: 20,
    chance: 0.4,
    reward: [1_500, 4_000],
    fine: 2_200,
    jail: 30,
    energy: 10,
  },
  {
    key: 'bank_job',
    emoji: '🏦',
    level: 30,
    chance: 0.25,
    reward: [5_000, 15_000],
    fine: 5_000,
    jail: 45,
    energy: 15,
  },
]);
export const CRIME_MAP = new Map(CRIMES.map((crime) => [crime.key, crime]));
export const CRIME_COOLDOWN = 10 * 60_000;
export const ROB_COOLDOWN = 60 * 60_000;
export const ROBBED_PROTECTION = 2 * 60 * 60_000;
export const HEIST_ROLES = Object.freeze(['hacker', 'driver', 'muscle', 'lookout']);

/** Takes up to `amount` from wallet then bank (fines). */
async function collect(tx, userId, amount, type, to = sys('treasury'), meta = {}) {
  const balances = await getUserBalances(tx, userId);
  const fromWallet = balances.wallet >= amount ? amount : balances.wallet;
  const rest = amount - fromWallet;
  const fromBank = balances.bank >= rest ? rest : balances.bank;
  const legs = [];
  if (fromWallet > 0n) legs.push({ from: wallet(userId), to, amount: fromWallet, type, meta });
  if (fromBank > 0n) legs.push({ from: { user: userId, kind: 'bank' }, to, amount: fromBank, type, meta });
  if (legs.length) await post(tx, legs, { userId });
  return fromWallet + fromBank;
}

async function jail(tx, userId, minutes) {
  const until = new Date(Date.now() + minutes * 60_000);
  await tx.update(users).set({ jailedUntil: until }).where(eq(users.id, userId));
  return until;
}

function assertFree(user) {
  if (isJailed(user)) throw new AppError('errors:jailed', { until: user.jailedUntil });
}

export async function commitCrime({ userId, crimeKey, operationId }) {
  const crime = CRIME_MAP.get(crimeKey);
  if (!crime) throw new ValidationError('errors:invalid_input');
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'crime', userId);
    const user = await lockUser(tx, userId);
    assertFree(user);
    if (!((user.prestige ?? 0) > 0 || user.level >= crime.level)) {
      throw new AppError('common:level_locked', { level: crime.level, current: user.level });
    }
    await useCooldown(tx, user.id, 'crime', CRIME_COOLDOWN);
    await spendEnergy(tx, user.id, crime.energy);
    const chance = Math.min(0.9, crime.chance * boostMultiplier(user, 'luck'));
    const success = random() < chance;
    const result = { crime: crime.key, success, chance, reward: 0n, fine: 0n, jailedUntil: null };
    if (success) {
      const amount = await affordable(tx, reward(randInt(crime.reward[0], crime.reward[1])));
      await post(
        tx,
        [{ from: sys('treasury'), to: wallet(user.id), amount, type: 'crime', meta: { crime: crime.key } }],
        {
          userId: user.id,
        },
      );
      result.reward = amount;
      await incStat(tx, user.id, 'crimes_succeeded', 1);
      await incStat(tx, user.id, 'crime_income', Number(amount));
    } else {
      result.fine = await collect(tx, user.id, price(crime.fine), 'fine', sys('treasury'), {
        crime: crime.key,
      });
      if (random() < 0.6) result.jailedUntil = await jail(tx, user.id, crime.jail);
      await incStat(tx, user.id, 'crimes_failed', 1);
    }
    result.xp = await addXp(tx, user.id, success ? 20 : 8, { source: 'crime' });
    return result;
  });
}

/** Pays bail to leave jail immediately (2× an average fine, indexed). */
export async function payBail({ userId, operationId }) {
  return getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'bail', userId);
    const user = await lockUser(tx, userId);
    if (!isJailed(user)) throw new AppError('work:use.not_jailed');
    const minutes = Math.ceil((user.jailedUntil - Date.now()) / 60_000);
    const amount = price(200 + minutes * 60);
    await post(tx, [{ from: wallet(user.id), to: sys('treasury'), amount, type: 'bail' }], {
      userId: user.id,
    });
    await tx.update(users).set({ jailedUntil: null }).where(eq(users.id, user.id));
    return { amount };
  });
}

export const bailPrice = (user) =>
  price(200 + Math.ceil(Math.max(0, user.jailedUntil - Date.now()) / 60_000) * 60);

const isProtected = (user) =>
  Boolean(user.flags?.protectedUntil && new Date(user.flags.protectedUntil) > new Date());

/** Tries to rob another player's wallet. */
export async function rob({ robberId, targetId, operationId, guildId }) {
  if (String(robberId) === String(targetId)) throw new ValidationError('errors:self_target');
  const outcome = await getDb().transaction(async (tx) => {
    await claimOperation(tx, operationId, 'rob', robberId);
    const robber = await lockUser(tx, robberId);
    const target = await lockUser(tx, targetId);
    assertFree(robber);
    if (!isUnlocked(robber, 'rob'))
      throw new AppError('common:level_locked', { level: 10, current: robber.level });
    if (robber.passive) throw new AppError('crime:rob.you_passive');
    if (target.passive || target.level < 10) throw new AppError('crime:rob.target_passive');
    if (isProtected(target)) throw new AppError('crime:rob.protected');
    if (target.frozen) throw new AppError('errors:target_frozen');
    const recently = await getCooldown(tx, target.id, 'robbed');
    if (recently) throw new AppError('crime:rob.recently', { until: recently });
    const minimum = price(500);
    const targetCash = (await getUserBalances(tx, target.id)).wallet;
    const robberCash = (await getUserBalances(tx, robber.id)).wallet;
    if (targetCash < minimum) throw new AppError('crime:rob.poor_target', { min: minimum });
    if (robberCash < minimum) throw new AppError('crime:rob.need_cash', { min: minimum });
    await useCooldown(tx, robber.id, 'rob', ROB_COOLDOWN);
    await spendEnergy(tx, robber.id, 8);
    const result = {
      robber,
      target,
      success: false,
      stolen: 0n,
      fine: 0n,
      padlock: false,
      insured: 0n,
      jailedUntil: null,
    };

    if ((await countItem(tx, target.id, 'padlock')) > 0) {
      await removeItem(tx, target.id, 'padlock', 1);
      result.padlock = true;
      result.fine = await collect(tx, robber.id, mulRate(robberCash, 0.05), 'rob_fine', wallet(target.id), {
        padlock: true,
      });
      await incStat(tx, robber.id, 'robs_failed', 1);
      return result;
    }

    const levelDiff = (robber.level - target.level) * 0.01;
    const chance = Math.max(0.2, Math.min(0.7, 0.45 + levelDiff)) * boostMultiplier(robber, 'luck');
    if (random() < chance) {
      const share = 0.1 + random() * 0.15;
      const cap = price(50_000);
      let stolen = mulRate(targetCash, share);
      if (stolen > cap) stolen = cap;
      await post(
        tx,
        [
          {
            from: wallet(target.id),
            to: wallet(robber.id),
            amount: stolen,
            type: 'rob',
            counterpartyId: target.id,
          },
        ],
        {
          userId: robber.id,
          guildId,
        },
      );
      result.success = true;
      result.stolen = stolen;
      result.insured = await claimInsurance(tx, {
        userId: target.id,
        type: 'theft',
        loss: stolen,
        meta: { robber: robber.id },
      });
      await setCooldown(tx, target.id, 'robbed', ROBBED_PROTECTION);
      await incStat(tx, robber.id, 'robs_succeeded', 1);
      await incStat(tx, robber.id, 'stolen', Number(stolen));
      await incStat(tx, target.id, 'times_robbed', 1);
    } else {
      const fine = mulRate(robberCash, 0.1);
      result.fine = await collect(
        tx,
        robber.id,
        fine > minimum / 2n ? fine : minimum / 2n,
        'rob_fine',
        wallet(target.id),
      );
      if (random() < 0.3) result.jailedUntil = await jail(tx, robber.id, 10);
      await incStat(tx, robber.id, 'robs_failed', 1);
    }
    result.xp = await addXp(tx, robber.id, result.success ? 25 : 8, { source: 'rob' });
    return result;
  });
  await notify('robbed', {
    userId: outcome.target.id,
    locale: userLocale(outcome.target),
    robberId: outcome.robber.id,
    success: outcome.success,
    padlock: outcome.padlock,
    stolen: outcome.stolen,
    insured: outcome.insured,
    fine: outcome.fine,
  });
  return outcome;
}

/* ───────────────────────────── Heists (co-op) ───────────────────────────── */

const HEIST_LOBBY_MS = 3 * 60_000;
const HEIST_COOLDOWN = 2 * 60 * 60_000;

export async function createHeist({ leaderId, role, guildId, channelId }) {
  if (!HEIST_ROLES.includes(role)) throw new ValidationError('errors:invalid_input');
  return getDb().transaction(async (tx) => {
    const leader = await lockUser(tx, leaderId);
    assertFree(leader);
    if (!isUnlocked(leader, 'heist'))
      throw new AppError('common:level_locked', { level: 30, current: leader.level });
    const busy = await getCooldown(tx, leader.id, 'heist');
    if (busy) throw new AppError('errors:cooldown', { expiresAt: busy });
    if (energyOf(leader).energy < 15)
      throw new AppError('errors:not_enough_energy', { energy: energyOf(leader).energy, needed: 15 });
    return createSession(tx, {
      userId: leader.id,
      kind: 'heist',
      state: { crew: [{ userId: leader.id, role }], startsAt: Date.now() + HEIST_LOBBY_MS },
      ttlMs: HEIST_LOBBY_MS + 5 * 60_000,
      guildId,
      channelId,
    });
  });
}

export async function joinHeist({ sessionId, userId, role }) {
  if (!HEIST_ROLES.includes(role)) throw new ValidationError('errors:invalid_input');
  return getDb().transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, { forUpdate: true, kind: 'heist' });
    const crew = session.state.crew;
    if (crew.length >= 6) throw new AppError('crime:heist.full');
    if (crew.some((member) => member.userId === String(userId))) throw new AppError('crime:heist.already');
    const user = await lockUser(tx, userId);
    assertFree(user);
    if (!isUnlocked(user, 'heist'))
      throw new AppError('common:level_locked', { level: 30, current: user.level });
    const busy = await getCooldown(tx, user.id, 'heist');
    if (busy) throw new AppError('errors:cooldown', { expiresAt: busy });
    if (energyOf(user).energy < 15)
      throw new AppError('errors:not_enough_energy', { energy: energyOf(user).energy, needed: 15 });
    const next = { ...session.state, crew: [...crew, { userId: user.id, role }] };
    return updateSession(tx, session.id, { state: next });
  });
}

/** Success chance from crew composition. */
export function heistChance(crew) {
  const roles = new Set(crew.map((member) => member.role));
  return Math.min(0.75, 0.2 + roles.size * 0.1 + Math.max(0, crew.length - 3) * 0.03);
}

export async function startHeist({ sessionId, userId }) {
  const result = await getDb().transaction(async (tx) => {
    const session = await requireActiveSession(tx, sessionId, { forUpdate: true, kind: 'heist' });
    if (session.userId !== String(userId)) throw new AppError('errors:not_your_session');
    const crew = session.state.crew;
    if (crew.length < 3) throw new AppError('crime:heist.need_crew', { min: 3 });
    const chance = heistChance(crew);
    const success = random() < chance;
    const members = [];
    for (const member of crew) {
      const user = await lockUser(tx, member.userId);
      await spendEnergy(tx, user.id, 15).catch(() => {});
      await setCooldown(tx, user.id, 'heist', HEIST_COOLDOWN);
      members.push(user);
    }
    let loot = 0n;
    let share = 0n;
    if (success) {
      const target = reward(2_500 * crew.length ** 1.3);
      let source = sys('events');
      loot = await affordable(tx, target, { source, allowZero: true });
      if (loot <= 0n) {
        source = sys('treasury');
        loot = await affordable(tx, target);
      }
      share = loot / BigInt(crew.length);
      await post(
        tx,
        members.map((user) => ({
          from: source,
          to: wallet(user.id),
          amount: share,
          type: 'heist',
          meta: { session: session.id },
        })),
        { userId },
      );
      for (const user of members) await incStat(tx, user.id, 'heists_succeeded', 1);
    } else {
      for (const user of members) {
        await collect(tx, user.id, price(1_000), 'fine', sys('treasury'), { heist: session.id });
        await jail(tx, user.id, 15);
        await incStat(tx, user.id, 'heists_failed', 1);
      }
    }
    for (const user of members) await addXp(tx, user.id, success ? 60 : 15, { source: 'heist' });
    await updateSession(tx, session.id, {
      status: 'settled',
      state: { ...session.state, success, loot: loot.toString(), share: share.toString() },
    });
    return { success, chance, loot, share, crew };
  });
  return result;
}
