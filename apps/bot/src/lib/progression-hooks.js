import { createLogger, notifier, setting, users } from '@mintora/core';
import { DAILY_COOLDOWN } from '@mintora/core/economy/rewards.js';
import { payAchievementRewards } from '@mintora/core/progression/achievements.js';
import { addXp } from '@mintora/core/progression/levels.js';
import { ensureQuests, questPeriodKeys, questsCompletedSince } from '@mintora/core/progression/quests.js';
import { reminderEnabled, scheduleReminder } from '@mintora/core/progression/reminders.js';
import { button, card, cid, renderNotification, view } from '@mintora/discord-ui';
import { levelUpCard } from '@mintora/discord-ui/canvas/index.js';
import { AttachmentBuilder, MessageFlags } from 'discord.js';
import { achievementLabel, questTitle } from './progress.js';

/**
 * Progression around every interaction:
 *  before → hand out today's quests (cached per process and period)
 *  after  → command XP (spam limited), achievement payouts, quest-complete
 *           notices, level-up card, reminders, queued `ctx.notice()` lines —
 *           delivered together in one ephemeral follow-up.
 */
const log = createLogger('progress');
const EXEMPT_MODULES = new Set(['admin']);
const ensured = new Map();
const lastCommandXp = new Map();

function trim(map, max = 100_000) {
  if (map.size > max) map.clear();
}

async function beforeInteraction(ctx, entry) {
  if (EXEMPT_MODULES.has(entry.module)) return;
  const keys = questPeriodKeys();
  const marker = `${keys.daily}|${keys.weekly}`;
  if (ensured.get(ctx.userId) === marker) return;
  await ensureQuests(ctx.userId);
  ensured.set(ctx.userId, marker);
  trim(ensured);
}

async function commandXp(ctx) {
  const cfg = setting('progression');
  const now = Date.now();
  if (now - (lastCommandXp.get(ctx.userId) ?? 0) < cfg.commandXpCooldownSeconds * 1000) return;
  lastCommandXp.set(ctx.userId, now);
  trim(lastCommandXp);
  await addXp(null, ctx.userId, cfg.commandXp, { source: 'commands' });
}

async function scheduleReminders(before, after) {
  if (
    reminderEnabled(after, 'daily') &&
    after.lastDailyAt &&
    (!before.lastDailyAt || after.lastDailyAt > before.lastDailyAt)
  ) {
    await scheduleReminder(null, after.id, 'daily', new Date(after.lastDailyAt.getTime() + DAILY_COOLDOWN));
  }
  if (reminderEnabled(after, 'energy')) {
    const energy = users.energyOf(after);
    if (energy.fullAt && energy.energy < users.energyOf(before).energy)
      await scheduleReminder(null, after.id, 'energy', energy.fullAt);
  }
}

export async function afterInteraction(ctx, entry, { command = false } = {}) {
  if (ctx.modalShown || EXEMPT_MODULES.has(entry.module)) return;
  const { t, f } = ctx;
  const lines = [];
  const rows = [];
  const files = [];
  const body = [];

  if (command) await commandXp(ctx).catch((error) => log.debug({ err: error }, 'command xp failed'));

  const paid = await payAchievementRewards(ctx.userId).catch((error) => {
    log.warn({ err: error, user: ctx.userId }, 'achievement payout failed');
    return [];
  });
  for (const reward of paid) {
    lines.push(
      `${t('progress:notices.achievement', { name: achievementLabel(ctx, reward.key, reward.tier) })} · +${f.money(reward.coins)} · +${f.num(reward.xp)} XP`,
    );
    if (reward.badge)
      lines.push(`-# 📛 ${t('progress:notices.badge', { badge: t(`progress:badges.${reward.key}`) })}`);
  }

  const completed = await questsCompletedSince(ctx.userId, new Date(ctx.startedAt)).catch(() => []);
  for (const quest of completed)
    lines.push(`✅ ${t('progress:notices.quest', { quest: questTitle(ctx, quest) })}`);
  if (completed.length) {
    rows.push([
      button({
        id: cid('quests', 'claim', ctx.userId),
        label: t('progress:quests.claim_all'),
        emoji: '🎁',
        style: 'success',
      }),
    ]);
  }

  const before = ctx.user;
  const after = await users.getUser(ctx.userId).catch(() => null);
  if (after && before) {
    if (after.level > before.level && after.prestige === before.prestige) {
      try {
        const png = await levelUpCard({
          name: ctx.discordUser.globalName ?? ctx.discordUser.username ?? 'Player',
          avatarUrl: ctx.avatarUrl,
          level: after.level,
          rewards: [`LEVEL ${before.level} → ${after.level}`],
        });
        files.push(new AttachmentBuilder(png, { name: 'levelup.png' }));
        body.push({
          gallery: [
            {
              url: 'attachment://levelup.png',
              description: t('progress:notices.level_up', { level: after.level }),
            },
          ],
        });
      } catch (error) {
        log.debug({ err: error }, 'level-up card failed');
      }
      lines.unshift(`⭐ ${t('progress:notices.level_up', { level: after.level })}`);
    }
    await scheduleReminders(before, after).catch((error) =>
      log.debug({ err: error }, 'reminder scheduling failed'),
    );
  }

  lines.push(...ctx.notices);
  await deliverInbox(ctx);
  if (!lines.length && !files.length) return;
  body.push(lines.join('\n'));
  await ctx.followUp(
    view(card({ accent: 'level', icon: '✨', title: t('progress:notices.title'), body, rows }), {
      ephemeral: true,
      files,
    }),
  );
}

/**
 * Notifications whose DM could not be delivered (season prize, lottery win,
 * contract payout…) are shown privately after the player's next interaction.
 */
async function deliverInbox(ctx) {
  if (!ctx.user?.flags?.inbox?.length) return;
  const inbox = await notifier.takeInbox(ctx.userId).catch((error) => {
    log.warn({ err: error, user: ctx.userId }, 'inbox read failed');
    return [];
  });
  for (const entry of inbox) {
    try {
      const payload = renderNotification(entry.type, { ...entry.data, locale: ctx.locale });
      if (payload) await ctx.followUp({ ...payload, flags: (payload.flags ?? 0) | MessageFlags.Ephemeral });
    } catch (error) {
      log.debug({ err: error, type: entry.type }, 'inbox entry failed');
    }
  }
}

export function installProgressionHooks(registry) {
  registry.beforeCommand((ctx, command) => beforeInteraction(ctx, command));
  registry.beforeComponent((ctx, module) => beforeInteraction(ctx, module));
  registry.afterCommand((ctx, command) => afterInteraction(ctx, command, { command: true }));
  registry.afterComponent((ctx, module) => afterInteraction(ctx, module));
}
