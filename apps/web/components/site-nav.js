import { brand, inviteUrl as configInviteUrl } from '@mintora/config';
import Image from 'next/image';
import Link from 'next/link';
import { LocaleSwitch } from './locale-switch.js';

/** Bot invite link (bot + slash commands scopes). */
export const inviteUrl = () => configInviteUrl();

export function SiteNav({ t, locale }) {
  const { botName, supportInvite } = brand();
  return (
    <header className="border-b border-line/70 bg-bg/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 text-lg font-semibold">
          <Image src="/brand/logo.png" alt="" width={24} height={24} className="h-6 w-6" /> {botName}
        </Link>
        <nav className="flex flex-wrap items-center gap-1 text-sm">
          <Link href="/markets" className="rounded-lg px-3 py-1.5 text-muted hover:bg-panel-2 hover:text-ink">
            {t('panel:site.nav_markets')}
          </Link>
          <Link
            href="/leaderboard"
            className="rounded-lg px-3 py-1.5 text-muted hover:bg-panel-2 hover:text-ink"
          >
            {t('panel:site.nav_leaderboard')}
          </Link>
          {supportInvite ? (
            <a
              href={supportInvite}
              className="rounded-lg px-3 py-1.5 text-muted hover:bg-panel-2 hover:text-ink"
              rel="noreferrer"
            >
              {t('panel:site.nav_support')}
            </a>
          ) : null}
          <Link href="/panel" className="rounded-lg px-3 py-1.5 text-muted hover:bg-panel-2 hover:text-ink">
            {t('panel:site.nav_panel')}
          </Link>
          <LocaleSwitch current={locale} />
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter({ t }) {
  const { botName, currencyName } = brand();
  return (
    <footer className="mt-16 border-t border-line/70">
      <div className="mx-auto flex max-w-6xl flex-wrap items-start justify-between gap-4 px-4 py-8 text-xs text-muted">
        <p className="max-w-2xl">
          {t('panel:site.footer_disclaimer', { bot: botName, currency: currencyName })}
        </p>
        <nav className="flex gap-4">
          <Link href="/terms" className="hover:text-ink">
            {t('panel:site.terms')}
          </Link>
          <Link href="/privacy" className="hover:text-ink">
            {t('panel:site.privacy')}
          </Link>
        </nav>
      </div>
    </footer>
  );
}
