import Link from 'next/link';
import { withParams } from '@/lib/filters.js';

/** Previous / next links that keep the current filters. */
export function Pager({ base, params, page, pages, hasMore, t }) {
  const next = pages ? page < pages : hasMore;
  if (page <= 1 && !next) return null;
  return (
    <div className="mt-4 flex items-center justify-between text-sm">
      {page > 1 ? (
        <Link href={withParams(base, params, { page: page - 1 })} className="text-brand hover:underline">
          ← {t('panel:common.previous')}
        </Link>
      ) : (
        <span />
      )}
      <span className="text-muted">
        {pages ? t('panel:common.page_of', { page, pages }) : t('panel:common.page', { page })}
      </span>
      {next ? (
        <Link href={withParams(base, params, { page: page + 1 })} className="text-brand hover:underline">
          {t('panel:common.next')} →
        </Link>
      ) : (
        <span />
      )}
    </div>
  );
}
