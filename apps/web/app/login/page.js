import { brand } from '@mintora/config';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LocaleSwitch } from '@/components/locale-switch.js';
import { getT } from '@/lib/i18n.js';
import { oauthConfigured } from '@/lib/oauth.js';
import { currentStaff, devLoginEnabled } from '@/lib/session.js';

export const dynamic = 'force-dynamic';

const ERRORS = new Set(['denied', 'state', 'oauth', 'not_staff', 'oauth_not_configured', 'no_owner']);

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('panel:login.title'), robots: { index: false } };
}

export default async function LoginPage({ searchParams }) {
  const params = await searchParams;
  if (await currentStaff().catch(() => null)) redirect('/panel');
  const { t, locale } = await getT();
  const { botName } = brand();
  const error = ERRORS.has(params.error) ? params.error : null;
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-panel p-8 shadow-2xl shadow-black/40">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 text-lg font-semibold">
            <span className="text-brand">Ⓜ</span> {botName}
          </Link>
          <LocaleSwitch current={locale} />
        </div>
        <h1 className="mt-8 text-xl font-semibold">{t('panel:login.title')}</h1>
        <p className="mt-1 text-sm text-muted">{t('panel:login.subtitle')}</p>
        {error ? (
          <p
            role="alert"
            className="mt-4 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
          >
            {t(`panel:login.errors.${error}`)}
          </p>
        ) : null}
        {params.signed_out ? (
          <p className="mt-4 rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm text-muted">
            {t('panel:login.signed_out')}
          </p>
        ) : null}
        <a
          href="/api/auth/login"
          aria-disabled={!oauthConfigured()}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-[#5865F2] px-4 py-2.5 font-semibold text-white hover:opacity-90 aria-disabled:pointer-events-none aria-disabled:opacity-50"
        >
          {t('panel:login.discord')}
        </a>
        {devLoginEnabled() ? (
          <a
            href="/api/auth/dev"
            className="mt-3 flex w-full items-center justify-center rounded-lg border border-warning/50 px-4 py-2 text-sm font-medium text-warning hover:bg-warning/10"
          >
            {t('panel:login.dev')}
          </a>
        ) : null}
        <p className="mt-6 text-xs text-muted">{t('panel:login.staff_only')}</p>
      </div>
    </main>
  );
}
