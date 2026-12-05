import { AppError, bans, guilds, setting, staff, users } from '@mintora/core';
import { alert, button, card, view } from '@mintora/discord-ui';
import { consume } from './ratelimit.js';

/** Error that carries a fully rendered view (e.g. the banned card). */
export class GuardError extends AppError {
  constructor(key, vars = {}, { render, level = 'warning' } = {}) {
    super(key, vars, { level });
    this.name = 'GuardError';
    this.render = render;
  }
}

const ECONOMY_EXEMPT_MODULES = new Set(['general', 'admin', 'support', 'settings']);

/**
 * Runs all guards for a command or component. Throws GuardError / AppError
 * when the interaction must not proceed.
 * @param {import('./context.js').Context} ctx
 * @param {object} guards
 */
export async function runGuards(ctx, guards = {}, moduleName = 'general') {
  const isStaffMember = await staff.isStaff(ctx.userId);

  // 1. maintenance mode
  const maintenance = setting('maintenance');
  if (maintenance.enabled && !isStaffMember && !guards.allowDuringMaintenance) {
    throw new GuardError(
      'common:maintenance_body',
      {},
      {
        render: (c) =>
          view(
            card({
              accent: 'warning',
              icon: '🛠️',
              title: c.t('common:maintenance_title'),
              body: [
                c.t('common:maintenance_body', { bot: c.brand.botName }),
                maintenance.message || c.t('common:maintenance_default'),
              ],
            }),
            { ephemeral: true },
          ),
      },
    );
  }

  // 2. blacklisted guild
  if (ctx.guildId && (await guilds.isGuildBlacklisted(ctx.guildId))) {
    throw new GuardError('errors:guild_blacklisted');
  }

  // 3. bot ban
  if (!guards.allowWhenBanned) {
    const ban = await bans.getActiveBan(ctx.userId);
    if (ban) throw new GuardError('moderation:banned_card.title', {}, { render: (c) => bannedView(c, ban) });
  }

  // 4. rate limit
  if (!isStaffMember) {
    const limit = consume(ctx.userId, setting('antiAbuse').rateLimit);
    if (!limit.allowed) throw new GuardError('common:rate_limited', { when: limit.retryAt });
  }

  // 5. staff permission
  if (guards.permission && !(await staff.hasPermission(ctx.userId, guards.permission))) {
    throw new GuardError('common:staff_only');
  }

  // 6. guild only
  if (guards.guildOnly && !ctx.guildId) throw new GuardError('common:guild_only');

  // 7. account age for economy features
  const economy = guards.economy ?? !ECONOMY_EXEMPT_MODULES.has(moduleName);
  if (economy && !isStaffMember) {
    const minDays = setting('antiAbuse').minAccountAgeDays;
    if (users.accountAgeDays(ctx.user) < minDays)
      throw new GuardError('common:account_too_new', { days: minDays });
  }

  // 8. feature flags (global + per guild)
  const feature = guards.feature ?? moduleName;
  const features = setting('features');
  if (feature in features && features[feature] === false) throw new GuardError('common:module_disabled');
  if (ctx.guildConfig && guilds.isModuleDisabled(ctx.guildConfig, feature)) {
    throw new GuardError('common:module_disabled_guild');
  }

  // 9. level requirement
  if (guards.level && ctx.user.level < guards.level && !(ctx.user.prestige > 0)) {
    throw new GuardError('common:level_locked', { level: guards.level, current: ctx.user.level });
  }

  // 10. jail / frozen
  if (guards.notJailed && users.isJailed(ctx.user)) {
    throw new GuardError('errors:jailed', { until: ctx.user.jailedUntil });
  }
  if (economy && ctx.user.frozen && !guards.allowFrozen) throw new GuardError('errors:frozen');
}

export function bannedView(ctx, ban) {
  const body = [
    ctx.t('moderation:banned_card.description', { bot: ctx.brand.botName }),
    {
      fields: [
        [ctx.t('moderation:ban_dm.reason'), ban.reason],
        [
          ctx.t('moderation:ban_dm.duration'),
          ban.expiresAt
            ? ctx.t('moderation:ban_dm.until', {
                date: ctx.f.ts(ban.expiresAt, 'F'),
                relative: ctx.f.rel(ban.expiresAt),
              })
            : ctx.t('moderation:ban_dm.permanent'),
        ],
        [ctx.t('moderation:ban_dm.case'), `#${ban.id}`],
      ],
    },
    ban.appealable ? `-# ${ctx.t('moderation:banned_card.appeal_hint')}` : null,
  ];
  const rows = [];
  const appealRow = [];
  if (ban.appealable) {
    appealRow.push(
      button({
        id: `appeal:open:${ctx.userId}:${ban.id}`,
        label: ctx.t('moderation:ban_dm.appeal'),
        emoji: '📝',
      }),
    );
  }
  if (ctx.brand.supportInvite) {
    appealRow.push(button({ url: ctx.brand.supportInvite, label: ctx.t('common:support_server') }));
  }
  if (appealRow.length) rows.push(appealRow);
  return view(
    card({ accent: 'danger', icon: '⛔', title: ctx.t('moderation:banned_card.title'), body, rows }),
    { ephemeral: true },
  );
}

export { alert };
