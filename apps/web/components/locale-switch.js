'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { setLocale } from '@/app/_actions/locale.js';

export function LocaleSwitch({ current }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <select
      aria-label="Language"
      value={current}
      disabled={pending}
      onChange={(event) => {
        const locale = event.target.value;
        startTransition(async () => {
          await setLocale(locale);
          router.refresh();
        });
      }}
      className="rounded-lg border border-line bg-panel-2 px-2 py-1 text-sm"
    >
      <option value="en">English</option>
      <option value="tr">Türkçe</option>
    </select>
  );
}
