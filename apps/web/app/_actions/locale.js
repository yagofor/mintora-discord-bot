'use server';

import { cookies } from 'next/headers';
import { LOCALE_COOKIE, PANEL_LOCALES } from '@/lib/i18n.js';

/** Stores the chosen panel language for a year. */
export async function setLocale(locale) {
  if (!PANEL_LOCALES.includes(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, { path: '/', maxAge: 31_536_000, sameSite: 'lax' });
}
