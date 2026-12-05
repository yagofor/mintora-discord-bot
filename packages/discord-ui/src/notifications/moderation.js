import { button } from '../components.js';
import { cid } from '../ids.js';
import { card, view } from '../layout.js';
import { registerNotification } from '../notifier.js';

registerNotification('ban', ({ ban, botName, supportInvite }, { t, f }) => {
  const duration = ban.expiresAt
    ? t('moderation:ban_dm.until', {
        date: f.ts(new Date(ban.expiresAt), 'F'),
        relative: f.rel(new Date(ban.expiresAt)),
      })
    : t('moderation:ban_dm.permanent');
  const rows = [];
  const actions = [];
  if (ban.appealable) {
    actions.push(
      button({
        id: cid('appeal', 'open', ban.userId, ban.id),
        label: t('moderation:ban_dm.appeal'),
        emoji: '📝',
      }),
    );
  }
  if (supportInvite) actions.push(button({ url: supportInvite, label: t('common:support_server') }));
  if (actions.length) rows.push(actions);
  return view(
    card({
      accent: 'danger',
      icon: '⛔',
      title: t('moderation:ban_dm.title', { bot: botName }),
      body: [
        t('moderation:ban_dm.description', { bot: botName }),
        '---',
        {
          fields: [
            [`📝 ${t('moderation:ban_dm.reason')}`, `> ${ban.reason}`],
            [`⏳ ${t('moderation:ban_dm.duration')}`, duration],
            [`🗂️ ${t('moderation:ban_dm.case')}`, `\`#${ban.id}\``],
          ],
        },
        `-# ${ban.appealable ? t('moderation:ban_dm.appeal_hint') : t('moderation:ban_dm.no_appeal')}`,
      ],
      rows,
    }),
  );
});

registerNotification('unban', ({ reason, botName }, { t }) =>
  view(
    card({
      accent: 'success',
      icon: '✅',
      title: t('moderation:unban_dm.title', { bot: botName }),
      body: [
        t('moderation:unban_dm.description'),
        reason ? { fields: [[t('moderation:unban_dm.reason'), `> ${reason}`]] } : null,
      ],
    }),
  ),
);

registerNotification('ban_expired', ({ botName }, { t }) =>
  view(
    card({
      accent: 'success',
      icon: '🔓',
      title: t('moderation:ban_expired_dm.title', { bot: botName }),
      body: [t('moderation:ban_expired_dm.description')],
    }),
  ),
);

registerNotification('appeal_result', ({ accepted, response }, { t }) =>
  view(
    card({
      accent: accepted ? 'success' : 'danger',
      icon: accepted ? '✅' : '❌',
      title: t(
        accepted
          ? 'moderation:appeal_result_dm.accepted_title'
          : 'moderation:appeal_result_dm.rejected_title',
      ),
      body: [
        t(accepted ? 'moderation:appeal_result_dm.accepted' : 'moderation:appeal_result_dm.rejected'),
        response ? { fields: [[t('moderation:appeal_result_dm.response'), `> ${response}`]] } : null,
      ],
    }),
  ),
);

registerNotification('staff.ban', ({ ban, delivered }, { t, f }) =>
  view(
    card({
      accent: 'danger',
      icon: '⛔',
      title: t('moderation:staff.ban_title'),
      body: [
        {
          fields: [
            [t('moderation:staff.user'), `<@${ban.userId}> \`${ban.userId}\``],
            [t('moderation:staff.moderator'), ban.moderatorId ? `<@${ban.moderatorId}>` : '—'],
            [t('moderation:ban_dm.reason'), `> ${ban.reason}`],
            [
              t('moderation:ban_dm.duration'),
              ban.expiresAt ? f.rel(new Date(ban.expiresAt)) : t('moderation:ban_dm.permanent'),
            ],
            [t('moderation:staff.dm'), delivered ? '✅' : '❌'],
          ],
        },
      ],
      footer: `#${ban.id}${ban.evidence ? ` · ${ban.evidence}` : ''}`,
    }),
  ),
);

registerNotification('staff.unban', ({ userId, moderatorId, reason }, { t }) =>
  view(
    card({
      accent: 'success',
      icon: '✅',
      title: t('moderation:staff.unban_title'),
      body: [
        {
          fields: [
            [t('moderation:staff.user'), `<@${userId}> \`${userId}\``],
            [t('moderation:staff.moderator'), moderatorId ? `<@${moderatorId}>` : '—'],
            reason ? [t('moderation:ban_dm.reason'), reason] : null,
          ],
        },
      ],
    }),
  ),
);

registerNotification('staff.appeal', ({ appeal, ban }, { t }) =>
  view(
    card({
      accent: 'warning',
      icon: '📨',
      title: t('moderation:staff.appeal_title'),
      body: [
        {
          fields: [
            [t('moderation:staff.user'), `<@${appeal.userId}> \`${appeal.userId}\``],
            [t('moderation:ban_dm.reason'), `> ${ban.reason}`],
            ['Appeal', `> ${appeal.text.slice(0, 1500)}`],
          ],
        },
      ],
      rows: [
        [
          button({
            id: cid('appeal', 'accept', '0', appeal.id),
            label: t('moderation:staff.accept'),
            style: 'success',
          }),
          button({
            id: cid('appeal', 'reject', '0', appeal.id),
            label: t('moderation:staff.reject'),
            style: 'danger',
          }),
        ],
      ],
      footer: `#${appeal.id} · ban #${ban.id}`,
    }),
  ),
);
