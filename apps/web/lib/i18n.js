import { translator } from '@mintora/i18n';
import { cookies, headers } from 'next/headers';

export const PANEL_LOCALES = ['en', 'tr'];
export const LOCALE_COOKIE = 'mintora_locale';

/** Panel language: cookie → Accept-Language → English. */
export async function getLocale() {
  const store = await cookies();
  const chosen = store.get(LOCALE_COOKIE)?.value;
  if (PANEL_LOCALES.includes(chosen)) return chosen;
  const accept = (await headers()).get('accept-language') ?? '';
  return accept.toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

export async function getT() {
  const locale = await getLocale();
  return { t: translator(locale), locale };
}
