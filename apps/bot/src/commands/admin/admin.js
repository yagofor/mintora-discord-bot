import {
  audit,
  bans,
  guilds,
  ledger,
  monetary,
  money,
  sessions,
  settings,
  staff,
  time,
  users,
  ValidationError,
} from '@mintora/core';
import { alert, button, card, view } from '@mintora/discord-ui';
import { defineCommand, o } from '../../framework/define.js';
import { handleEventAdmin, handleGiveawayAdmin, handleSupportAdmin } from '../../support/admin.js';

const requireAmount = (input) => {
  const amount = money.parseAmount(input);
  if (!amount) throw new ValidationError('errors:invalid_amount');
  return amount;
};

async function previewCard(ctx, kind, amount, reason, sessionId) {
  const { t, f } = ctx;
  if (kind === 'burn') {
    return card({
      accent: 'warning',
      icon: '🔥',
      title: t('admin:burn.confirm_title', { amount: f.money(amount) }),
      body: [t('admin:burn.confirm_body'), reason ? `> ${reason}` : null],
      rows: [
        [
          button({
            id: ctx.id('burnok', sessionId),
            label: t('admin:burn.button'),
            style: 'danger',
            emoji: '🔥',
          }),
          button({ id: ctx.id('cancel', sessionId), label: t('common:cancel') }),
        ],
      ],
    });
  }
  const preview = await monetary.previewMint(amount);
  return card({
    accent: 'danger',
    icon: '🖨️',
    title: t('admin:mint.confirm_title', { amount: f.money(amount) }),
    subtitle: t('admin:mint.confirm_subtitle', { pct: f.pct(preview.ratioOfSupply) }),
    body: [
      t('admin:mint.warning'),
      '---',
      {
        fields: [
          [`🖨️ ${t('admin:mint.supply')}`, `${f.money(preview.supplyAfter, { compact: true })}`],
          [
            `🛒 ${t('admin:mint.cpi')}`,
            `${f.dec(preview.cpiBefore)} → **${f.dec(preview.cpiImmediate)}** → ~${f.dec(preview.cpiLongRun)}`,
          ],
          [`🎈 ${t('admin:mint.inflation')}`, f.delta(preview.inflationEstimate)],
          [`💸 ${t('admin:mint.savings')}`, `−${f.pct(preview.savingsLoss)}`],
          [
            `🤝 ${t('admin:mint.confidence')}`,
            `${f.dec(preview.confidenceBefore)} → **${f.dec(preview.confidenceAfter)}**`,
          ],
          [
            `📊 ${t('admin:mint.rate')}`,
            `${f.fixed(preview.policyRateBefore)}% → **${f.fixed(preview.policyRateAfter)}%** / ${t('admin:mint.day')}`,
          ],
          [`🥇 ${t('admin:mint.gold')}`, f.delta(preview.goldPriceChange)],
        ],
      },
      reason ? `-# ${t('common:reason')}: ${reason}` : null,
    ],
    rows: [
      [
        button({
          id: ctx.id('mintok', sessionId),
          label: t('admin:mint.button'),
          style: 'danger',
          emoji: '🖨️',
        }),
        button({ id: ctx.id('cancel', sessionId), label: t('common:cancel') }),
      ],
    ],
  });
}

async function userInfo(ctx, target) {
  const { t, f } = ctx;
  const user = await users.getUser(target.id);
  if (!user) throw new ValidationError('errors:user_not_found');
  const balances = await ledger.getUserBalances(null, user.id);
  const activeBan = await bans.getActiveBan(user.id);
  const history = await bans.banHistory(user.id);
  const record = await staff.getStaff(user.id);
  return card({
    accent: activeBan ? 'danger' : 'admin',
    icon: '🗂️',
    title: user.displayName || user.username || user.id,
    subtitle: `\`${user.id}\` · ${t('admin:info.joined')} ${f.ts(user.createdAt, 'D')}`,
    thumbnail: target.displayAvatarURL?.({ size: 128, extension: 'png' }),
    body: [
      {
        fields: [
          [`👛 ${t('admin:info.wallet')}`, f.money(balances.wallet)],
          [`🏦 ${t('admin:info.bank')}`, f.money(balances.bank)],
          [`💎 ${t('admin:info.networth')}`, f.money(user.netWorth)],
          [`⭐ ${t('common:level')}`, `${user.level} · ⭐×${user.prestige}`],
          [`🕒 ${t('admin:info.last_active')}`, f.rel(user.lastActiveAt)],
          [
            `🪪 ${t('admin:info.account_age')}`,
            `${Math.floor(users.accountAgeDays(user))} ${t('common:units.d')}`,
          ],
          [`🛡️ ${t('admin:info.staff')}`, record ? record.role : '—'],
          [`⛔ ${t('admin:info.ban')}`, activeBan ? `#${activeBan.id} · ${activeBan.reason}` : '—'],
          [`📚 ${t('admin:info.history')}`, String(history.length)],
          [`❄️ ${t('admin:info.frozen')}`, user.frozen ? '✅' : '—'],
        ],
        inline: true,
      },
    ],
  });
}

export default defineCommand({
  name: 'admin',
  module: 'admin',
  scope: 'support',
  defaultMemberPermissions: '1099511627776',
  guards: { economy: false, allowDuringMaintenance: true },
  options: [
    o.group('user', [
      o.sub('ban', [
        o.user('user', { required: true }),
        o.string('reason', { required: true, maxLength: 1000 }),
        o.string('duration', { maxLength: 20 }),
        o.string('evidence', { maxLength: 500 }),
        o.bool('appealable'),
      ]),
      o.sub('unban', [o.user('user', { required: true }), o.string('reason', { maxLength: 500 })]),
      o.sub('info', [o.user('user', { required: true })]),
      o.sub('freeze', [o.user('user', { required: true }), o.bool('frozen', { required: true })]),
    ]),
    o.group('economy', [
      o.sub('mint', [
        o.amount('amount', { amountSource: 'none' }),
        o.string('reason', { required: true, maxLength: 300 }),
      ]),
      o.sub('burn', [
        o.amount('amount', { amountSource: 'none' }),
        o.string('reason', { required: true, maxLength: 300 }),
      ]),
      o.sub('status'),
    ]),
    o.group('guild', [
      o.sub('blacklist', [
        o.string('id', { required: true, maxLength: 20 }),
        o.string('reason', { required: true }),
      ]),
      o.sub('unblacklist', [o.string('id', { required: true, maxLength: 20 })]),
    ]),
    o.group('system', [
      o.sub('maintenance', [o.bool('enabled', { required: true }), o.string('message', { maxLength: 500 })]),
    ]),
    o.group('support', [o.sub('setup'), o.sub('automod'), o.sub('status')]),
    o.group('event', [
      o.sub('start', [
        o.string('type', {
          required: true,
          choices: ['trivia', 'math', 'chest', 'boss', 'prediction', 'auction', 'wordhunt', 'effect'],
        }),
      ]),
      o.sub('end'),
    ]),
    o.group('giveaway', [
      o.sub('start', [
        o.string('title', { required: true, maxLength: 100 }),
        o.int('coins', { required: true, min: 100, max: 100_000_000 }),
        o.int('winners', { min: 1, max: 20 }),
        o.number('hours', { min: 0.1, max: 336 }),
        o.int('level', { min: 1, max: 100 }),
      ]),
      o.sub('end', [o.int('id', { required: true, min: 1 })]),
      o.sub('reroll', [o.int('id', { required: true, min: 1 }), o.int('winners', { min: 1, max: 10 })]),
    ]),
    o.group('staff', [
      o.sub('set', [
        o.user('user', { required: true }),
        o.string('role', {
          required: true,
          choices: ['admin', 'economist', 'moderator', 'support', 'viewer'],
        }),
      ]),
      o.sub('remove', [o.user('user', { required: true })]),
      o.sub('list'),
    ]),
  ],

  async run(ctx) {
    const group = ctx.group();
    const sub = ctx.sub();
    const { t, f } = ctx;
    const key = `${group}.${sub}`;
    const permissionByKey = {
      'user.ban': 'users.ban',
      'user.unban': 'users.ban',
      'user.info': 'users.view',
      'user.freeze': 'users.edit',
      'economy.mint': 'economy.mint',
      'economy.burn': 'economy.mint',
      'economy.status': 'economy.view',
      'guild.blacklist': 'guilds.manage',
      'guild.unblacklist': 'guilds.manage',
      'system.maintenance': 'settings.manage',
      'staff.set': 'staff.manage',
      'staff.remove': 'staff.manage',
      'staff.list': 'users.view',
      'support.setup': 'support.manage',
      'support.automod': 'support.manage',
      'support.status': 'support.manage',
      'event.start': 'events.manage',
      'event.end': 'events.manage',
      'giveaway.start': 'events.manage',
      'giveaway.end': 'events.manage',
      'giveaway.reroll': 'events.manage',
    };
    await staff.requirePermission(ctx.userId, permissionByKey[key]);
    if (group === 'support') return handleSupportAdmin(ctx, sub);
    if (group === 'event') return handleEventAdmin(ctx, sub);
    if (group === 'giveaway') return handleGiveawayAdmin(ctx, sub);

    switch (key) {
      case 'user.ban': {
        const target = ctx.userOption('user', true);
        if (target.bot) throw new ValidationError('errors:bot_target');
        const durationInput = ctx.str('duration');
        const durationMs = durationInput ? time.parseDuration(durationInput) : null;
        if (
          durationInput &&
          durationMs === null &&
          !['perm', 'permanent', 'kalıcı', 'kalici'].includes(durationInput)
        ) {
          throw new ValidationError('errors:invalid_duration');
        }
        await ctx.defer({ ephemeral: true });
        await users.ensureUser(target);
        const ban = await bans.banUser({
          userId: target.id,
          reason: ctx.str('reason', true),
          durationMs,
          evidence: ctx.str('evidence'),
          moderatorId: ctx.userId,
          appealable: ctx.bool('appealable') ?? true,
        });
        return ctx.reply(
          view(
            alert(
              'success',
              t('admin:ban.done_title'),
              t('admin:ban.done', {
                user: `<@${target.id}>`,
                id: ban.id,
                until: ban.expiresAt ? f.rel(ban.expiresAt) : t('common:permanent'),
                dm: ban.dmDelivered ? '✅' : `❌ ${t('admin:ban.dm_failed')}`,
              }),
            ),
            { ephemeral: true },
          ),
        );
      }
      case 'user.unban': {
        const target = ctx.userOption('user', true);
        await ctx.defer({ ephemeral: true });
        await bans.unbanUser({ userId: target.id, reason: ctx.str('reason') ?? '', moderatorId: ctx.userId });
        return ctx.reply(
          view(
            alert('success', t('admin:unban.done_title'), t('admin:unban.done', { user: `<@${target.id}>` })),
            { ephemeral: true },
          ),
        );
      }
      case 'user.info': {
        const target = ctx.userOption('user', true);
        return ctx.reply(view(await userInfo(ctx, target), { ephemeral: true }));
      }
      case 'user.freeze': {
        const target = ctx.userOption('user', true);
        const frozen = ctx.bool('frozen', true);
        await users.ensureUser(target);
        await users.updateUser(null, target.id, { frozen });
        await audit.audit(null, {
          actorId: ctx.userId,
          action: frozen ? 'user.freeze' : 'user.unfreeze',
          targetType: 'user',
          targetId: target.id,
        });
        return ctx.reply(
          view(
            alert(
              'success',
              t('admin:freeze.title'),
              t(frozen ? 'admin:freeze.frozen' : 'admin:freeze.unfrozen', { user: `<@${target.id}>` }),
            ),
            { ephemeral: true },
          ),
        );
      }
      case 'economy.mint':
      case 'economy.burn': {
        const amount = requireAmount(ctx.str('amount', true));
        const reason = ctx.str('reason', true);
        const session = await sessions.createSession(null, {
          userId: ctx.userId,
          kind: `admin_${sub}`,
          state: { amount: amount.toString(), reason },
          ttlMs: 5 * 60_000,
        });
        return ctx.reply(view(await previewCard(ctx, sub, amount, reason, session.id), { ephemeral: true }));
      }
      case 'economy.status': {
        const report = await ledger.auditLedger();
        const state = await monetary.getMonetaryState(null, { fresh: true });
        const system = await ledger.getSystemBalances(null);
        return ctx.reply(
          view(
            card({
              accent: report.ok ? 'success' : 'danger',
              icon: report.ok ? '✅' : '🚨',
              title: t('admin:status.title'),
              body: [
                {
                  fields: [
                    [
                      t('admin:status.ledger'),
                      report.ok
                        ? t('admin:status.balanced')
                        : t('admin:status.unbalanced', { diff: f.money(report.difference) }),
                    ],
                    [t('admin:status.supply'), f.money(state.totalSupply)],
                    [t('admin:status.cpi'), f.dec(state.cpi)],
                    [t('admin:status.rate'), `${f.fixed(state.policyRate)}%`],
                    [t('admin:status.confidence'), f.dec(state.confidence)],
                    [t('admin:status.phase'), t(`common:phases.${state.phase}`)],
                  ],
                  inline: true,
                },
                '---',
                Object.entries(system)
                  .map(([name, balance]) => `\`${name.padEnd(9)}\` ${f.money(balance)}`)
                  .join('\n'),
              ],
            }),
            { ephemeral: true },
          ),
        );
      }
      case 'guild.blacklist': {
        const guildId = ctx.str('id', true);
        await guilds.blacklistGuild({ guildId, reason: ctx.str('reason', true), moderatorId: ctx.userId });
        await ctx.client.shard
          ?.broadcastEval((client, { id }) => client.guilds.cache.get(id)?.leave(), {
            context: { id: guildId },
          })
          .catch(() => {});
        return ctx.reply(
          view(alert('success', t('admin:guild.title'), t('admin:guild.blacklisted', { id: guildId })), {
            ephemeral: true,
          }),
        );
      }
      case 'guild.unblacklist': {
        const guildId = ctx.str('id', true);
        await guilds.unblacklistGuild({ guildId, moderatorId: ctx.userId });
        return ctx.reply(
          view(alert('success', t('admin:guild.title'), t('admin:guild.unblacklisted', { id: guildId })), {
            ephemeral: true,
          }),
        );
      }
      case 'system.maintenance': {
        const enabled = ctx.bool('enabled', true);
        await settings.updateSetting(
          'maintenance',
          { enabled, message: ctx.str('message') ?? '' },
          { actorId: ctx.userId },
        );
        await audit.audit(null, { actorId: ctx.userId, action: 'system.maintenance', after: { enabled } });
        return ctx.reply(
          view(
            alert(
              enabled ? 'warning' : 'success',
              t('common:maintenance_title'),
              t(enabled ? 'admin:maintenance.on' : 'admin:maintenance.off'),
            ),
            { ephemeral: true },
          ),
        );
      }
      case 'staff.set': {
        const target = ctx.userOption('user', true);
        await staff.setStaff({ userId: target.id, role: ctx.str('role', true), actorId: ctx.userId });
        return ctx.reply(
          view(
            alert(
              'success',
              t('admin:staff.title'),
              t('admin:staff.set', { user: `<@${target.id}>`, role: ctx.str('role', true) }),
            ),
            { ephemeral: true },
          ),
        );
      }
      case 'staff.remove': {
        const target = ctx.userOption('user', true);
        await staff.removeStaff({ userId: target.id, actorId: ctx.userId });
        return ctx.reply(
          view(
            alert('success', t('admin:staff.title'), t('admin:staff.removed', { user: `<@${target.id}>` })),
            { ephemeral: true },
          ),
        );
      }
      case 'staff.list': {
        const list = await staff.listStaff();
        const lines = list.map(
          (entry) => `• <@${entry.userId}> — **${entry.role}**${entry.note ? ` · ${entry.note}` : ''}`,
        );
        return ctx.reply(
          view(
            card({
              accent: 'admin',
              icon: '🛡️',
              title: t('admin:staff.title'),
              body: [lines.join('\n') || t('common:none')],
            }),
            { ephemeral: true },
          ),
        );
      }
      default:
        return null;
    }
  },

  components: {
    async mintok(ctx) {
      await staff.requirePermission(ctx.userId, 'economy.mint');
      const session = await sessions.requireActiveSession(null, ctx.args[0], {
        userId: ctx.userId,
        kind: 'admin_mint',
      });
      await sessions.closeSession(null, session.id);
      const amount = BigInt(session.state.amount);
      const { preview } = await monetary.mint({
        amount,
        reason: session.state.reason,
        actorId: ctx.userId,
        source: 'bot',
      });
      return ctx.update(
        view(
          alert(
            'success',
            ctx.t('admin:mint.done_title'),
            ctx.t('admin:mint.done', {
              amount: ctx.f.money(amount),
              cpi: ctx.f.dec(preview.cpiImmediate),
              inflation: ctx.f.pct(preview.inflationEstimate),
            }),
          ),
        ),
      );
    },
    async burnok(ctx) {
      await staff.requirePermission(ctx.userId, 'economy.mint');
      const session = await sessions.requireActiveSession(null, ctx.args[0], {
        userId: ctx.userId,
        kind: 'admin_burn',
      });
      await sessions.closeSession(null, session.id);
      const amount = BigInt(session.state.amount);
      await monetary.burn({ amount, reason: session.state.reason, actorId: ctx.userId, source: 'bot' });
      return ctx.update(
        view(
          alert(
            'success',
            ctx.t('admin:burn.done_title'),
            ctx.t('admin:burn.done', { amount: ctx.f.money(amount) }),
          ),
        ),
      );
    },
    async cancel(ctx) {
      await sessions.closeSession(null, ctx.args[0], 'cancelled').catch(() => {});
      return ctx.update(view(alert('info', ctx.t('common:cancelled'))));
    },
  },
});
