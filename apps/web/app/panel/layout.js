import { brand } from '@mintora/config';
import { setting } from '@mintora/core';
import { LocaleSwitch } from '@/components/locale-switch.js';
import { Sidebar } from '@/components/sidebar.js';
import { getT } from '@/lib/i18n.js';
import { NAV } from '@/lib/nav.js';
import { can, requireStaff } from '@/lib/session.js';

export const dynamic = 'force-dynamic';

export const metadata = { robots: { index: false, follow: false } };

export default async function PanelLayout({ children }) {
  const member = await requireStaff();
  const { t, locale } = await getT();
  const items = NAV.filter(
    (item) => !item.permissions.length || item.permissions.some((permission) => can(member, permission)),
  ).map((item) => ({ href: item.href, icon: item.icon, label: t(`panel:nav.${item.key}`) }));
  const maintenance = setting('maintenance');
  return (
    <div className="md:flex">
      <Sidebar
        items={items}
        brand={brand().botName}
        user={{ username: member.username, role: t(`panel:roles.${member.role}`) }}
        logoutLabel={t('panel:nav.logout')}
      />
      <div className="min-w-0 flex-1">
        <header className="flex flex-wrap items-center justify-end gap-3 border-b border-line px-4 py-3 md:px-8">
          {maintenance?.enabled ? (
            <span className="mr-auto rounded-md bg-warning/15 px-2 py-1 text-xs font-medium text-warning">
              🛠 {t('panel:settings.maintenance_on')}
            </span>
          ) : null}
          <span className="text-sm text-muted md:hidden">{member.username}</span>
          <LocaleSwitch current={locale} />
          <a href="/api/auth/logout" className="text-sm text-muted hover:text-danger md:hidden">
            {t('panel:nav.logout')}
          </a>
        </header>
        <main className="mx-auto max-w-7xl p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
