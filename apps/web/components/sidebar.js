'use client';

import { clsx } from 'clsx';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function Sidebar({ items, brand, user, logoutLabel }) {
  const pathname = usePathname();
  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-line bg-panel md:min-h-screen md:w-60 md:border-r md:border-b-0">
      <div className="flex items-center gap-2 px-5 py-4 text-lg font-semibold">
        <Image src="/brand/logo.png" alt="" width={24} height={24} className="h-6 w-6" /> {brand}
      </div>
      <nav className="flex gap-1 overflow-x-auto px-3 pb-3 text-sm md:flex-col md:overflow-visible">
        {items.map((item) => {
          const active = item.href === '/panel' ? pathname === '/panel' : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={clsx(
                'whitespace-nowrap rounded-lg px-3 py-2',
                active ? 'bg-panel-2 text-ink' : 'text-muted hover:bg-panel-2/60 hover:text-ink',
              )}
            >
              <span className="mr-2">{item.icon}</span>
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto hidden border-t border-line px-5 py-4 text-sm md:block">
        <div className="truncate font-medium">{user.username}</div>
        <div className="text-xs text-muted">{user.role}</div>
        <a href="/api/auth/logout" className="mt-2 inline-block text-xs text-muted hover:text-danger">
          {logoutLabel}
        </a>
      </div>
    </aside>
  );
}
