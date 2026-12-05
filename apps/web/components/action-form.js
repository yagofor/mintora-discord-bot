'use client';

import { clsx } from 'clsx';
import { useActionState } from 'react';

/**
 * Form bound to a server action returning `{ ok, message }`. Shows the
 * result inline; `confirm` asks before submitting destructive actions.
 */
export function ActionForm({ action, children, submitLabel, tone = 'brand', confirm, className }) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form
      action={formAction}
      className={clsx('space-y-3', className)}
      onSubmit={(event) => {
        if (confirm && !window.confirm(confirm)) event.preventDefault();
      }}
    >
      {children}
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className={clsx(
            'rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50',
            tone === 'danger'
              ? 'bg-danger text-white hover:opacity-90'
              : tone === 'neutral'
                ? 'border border-line bg-panel-2 hover:border-muted'
                : 'bg-brand text-black hover:bg-brand-2',
          )}
        >
          {pending ? '…' : submitLabel}
        </button>
        {state?.message ? (
          <span className={clsx('text-sm', state.ok ? 'text-brand' : 'text-danger')}>{state.message}</span>
        ) : null}
      </div>
    </form>
  );
}
