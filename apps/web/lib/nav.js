/** Panel navigation; an item is shown when the member has any of its permissions. */
export const NAV = [
  { href: '/panel', key: 'dashboard', icon: '📊', permissions: [] },
  { href: '/panel/economy', key: 'economy', icon: '🏦', permissions: ['economy.view'] },
  { href: '/panel/users', key: 'users', icon: '👥', permissions: ['users.view'] },
  {
    href: '/panel/transactions',
    key: 'transactions',
    icon: '🧾',
    permissions: ['logs.view', 'economy.view'],
  },
  { href: '/panel/logs', key: 'logs', icon: '📜', permissions: ['logs.view'] },
  { href: '/panel/moderation', key: 'moderation', icon: '🛡️', permissions: ['users.ban'] },
  { href: '/panel/market', key: 'market', icon: '📈', permissions: ['market.manage', 'economy.view'] },
  { href: '/panel/casino', key: 'casino', icon: '🎰', permissions: ['casino.manage', 'economy.view'] },
  { href: '/panel/items', key: 'items', icon: '📦', permissions: ['items.manage'] },
  { href: '/panel/events', key: 'events', icon: '🎉', permissions: ['events.manage'] },
  { href: '/panel/support', key: 'support', icon: '🛟', permissions: ['support.manage'] },
  { href: '/panel/guilds', key: 'guilds', icon: '🌐', permissions: ['guilds.manage'] },
  { href: '/panel/staff', key: 'staff', icon: '🔑', permissions: ['staff.manage'] },
  { href: '/panel/settings', key: 'settings', icon: '⚙️', permissions: ['settings.manage', 'announce'] },
];
