import { clsx } from 'clsx';
import Link from 'next/link';

/* Small server-side UI kit for the panel (dark theme). */

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({ title, subtitle, actions, children, className }) {
  return (
    <section className={clsx('rounded-xl border border-line bg-panel p-5', className)}>
      {title || actions ? (
        <header className="mb-4 flex items-start justify-between gap-3">
          <div>
            {title ? (
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">{title}</h2>
            ) : null}
            {subtitle ? <p className="mt-1 text-xs text-muted">{subtitle}</p> : null}
          </div>
          {actions}
        </header>
      ) : null}
      {children}
    </section>
  );
}

const TONES = {
  neutral: 'bg-panel-2 text-ink',
  brand: 'bg-brand/15 text-brand',
  danger: 'bg-danger/15 text-danger',
  warning: 'bg-warning/15 text-warning',
  info: 'bg-info/15 text-info',
};

export function Badge({ tone = 'neutral', children }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium',
        TONES[tone] ?? TONES.neutral,
      )}
    >
      {children}
    </span>
  );
}

export function Stat({ label, value, hint, tone }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-muted">{label}</div>
      <div
        className={clsx(
          'num mt-2 text-2xl font-semibold',
          tone === 'danger' && 'text-danger',
          tone === 'brand' && 'text-brand',
        )}
      >
        {value}
      </div>
      {hint ? <div className="mt-1 text-xs text-muted">{hint}</div> : null}
    </div>
  );
}

export function Grid({ children, cols = 4 }) {
  const map = {
    2: 'md:grid-cols-2',
    3: 'md:grid-cols-3',
    4: 'md:grid-cols-2 xl:grid-cols-4',
    6: 'md:grid-cols-3 xl:grid-cols-6',
  };
  return <div className={clsx('grid grid-cols-1 gap-4', map[cols] ?? map[4])}>{children}</div>;
}

/**
 * @param {{ columns: { key: string, label: string, align?: 'right' | 'left', render?: (row: any) => any }[], rows: any[], empty?: string, rowKey?: (row: any, index: number) => any }} props
 */
export function Table({ columns, rows, empty = '—', rowKey }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
            {columns.map((column) => (
              <th
                key={column.key}
                className={clsx('px-3 py-2 font-medium', column.align === 'right' && 'text-right')}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((row, index) => (
              <tr
                key={rowKey ? rowKey(row, index) : index}
                className="border-b border-line/60 last:border-0 hover:bg-panel-2/60"
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={clsx('px-3 py-2 align-top', column.align === 'right' && 'num text-right')}
                  >
                    {column.render ? column.render(row) : String(row[column.key] ?? '—')}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={columns.length} className="px-3 py-8 text-center text-muted">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Tabs({ items }) {
  return (
    <nav className="mb-5 flex flex-wrap gap-1 rounded-lg border border-line bg-panel p-1 text-sm">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={clsx(
            'rounded-md px-3 py-1.5',
            item.active ? 'bg-panel-2 text-ink' : 'text-muted hover:text-ink',
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

export function LinkButton({ href, children, tone = 'neutral' }) {
  return (
    <Link
      href={href}
      className={clsx(
        'inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium',
        tone === 'brand'
          ? 'border-brand bg-brand text-black hover:bg-brand-2'
          : 'border-line bg-panel-2 hover:border-muted',
      )}
    >
      {children}
    </Link>
  );
}

export const inputClass =
  'w-full rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm outline-none focus:border-brand';

export function Field({ label, hint, children }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the form control is passed in as children
    <label className="block space-y-1">
      <span className="text-xs font-medium uppercase tracking-wide text-muted">{label}</span>
      {children}
      {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function Empty({ children }) {
  return (
    <div className="rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">
      {children}
    </div>
  );
}

export function KeyValue({ items, single = false }) {
  return (
    <dl className={clsx('grid grid-cols-1 gap-x-6 gap-y-2 text-sm', !single && 'sm:grid-cols-2')}>
      {items.filter(Boolean).map(([key, value]) => (
        <div key={key} className="flex justify-between gap-4 border-b border-line/50 py-1">
          <dt className="text-muted">{key}</dt>
          <dd className="num whitespace-nowrap text-right">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
