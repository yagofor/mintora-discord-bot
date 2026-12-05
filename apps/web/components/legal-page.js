import { brand } from '@mintora/config';
import { SiteFooter, SiteNav } from '@/components/site-nav.js';
import { getT } from '@/lib/i18n.js';
import { LEGAL_UPDATED, legalDocument } from '@/lib/legal.js';

export async function legalMetadata(kind) {
  const { locale } = await getT();
  const doc = legalDocument(kind, locale, brand());
  return { title: doc.title, description: doc.intro[0].slice(0, 160) };
}

/** Terms of Service / Privacy Policy page (English and Turkish). */
export async function LegalPage({ kind }) {
  const { t, locale } = await getT();
  const doc = legalDocument(kind, locale, brand());
  const updated = new Intl.DateTimeFormat(locale === 'tr' ? 'tr-TR' : 'en-GB', { dateStyle: 'long' }).format(
    new Date(`${LEGAL_UPDATED}T00:00:00Z`),
  );
  return (
    <>
      <SiteNav t={t} locale={locale} />
      <main className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">{doc.title}</h1>
        <p className="mt-2 text-sm text-muted">{t('panel:site.legal_updated', { date: updated })}</p>
        <div className="mt-8 space-y-4 leading-relaxed">
          {doc.intro.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </div>
        {doc.sections.map((section) => (
          <section key={section.h} className="mt-8">
            <h2 className="text-lg font-semibold">{section.h}</h2>
            {section.p?.map((text) => (
              <p key={text} className="mt-3 leading-relaxed text-ink/90">
                {text}
              </p>
            ))}
            {section.list ? (
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-relaxed text-ink/90">
                {section.list.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
      </main>
      <SiteFooter t={t} />
    </>
  );
}
