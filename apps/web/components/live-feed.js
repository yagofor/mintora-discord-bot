'use client';

import { useEffect, useState } from 'react';

/** Live transaction / command feed (Server-Sent Events from /api/live). */
export function LiveFeed({ emptyLabel, locale = 'en' }) {
  const [items, setItems] = useState([]);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const source = new EventSource('/api/live');
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    source.onmessage = (event) => {
      try {
        const batch = JSON.parse(event.data);
        setItems((current) => {
          const seen = new Set(current.map((item) => `${item.kind}-${item.id}`));
          return [...batch.filter((item) => !seen.has(`${item.kind}-${item.id}`)), ...current].slice(0, 60);
        });
      } catch {
        // ignore malformed frames
      }
    };
    return () => source.close();
  }, []);
  const time = new Intl.DateTimeFormat(locale === 'tr' ? 'tr-TR' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return (
    <div>
      <div className="mb-2 flex items-center gap-2 text-xs text-muted">
        <span
          className={`inline-block size-2 rounded-full ${connected ? 'bg-brand' : 'bg-muted'}`}
          aria-hidden
        />
        {connected ? 'live' : '…'}
      </div>
      {items.length ? (
        <ul className="max-h-96 space-y-1 overflow-y-auto font-mono text-xs">
          {items.map((item) => (
            <li
              key={`${item.kind}-${item.id}`}
              className="flex justify-between gap-3 border-b border-line/40 py-1"
            >
              <span className="text-muted">{item.at ? time.format(new Date(item.at)) : ''}</span>
              <span className={`truncate ${item.kind === 'command' ? 'text-info' : 'text-brand'}`}>
                {item.kind === 'command' ? `/${item.label}` : item.label}
              </span>
              <span className="truncate text-right text-muted">{item.detail}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{emptyLabel}</p>
      )}
    </div>
  );
}
