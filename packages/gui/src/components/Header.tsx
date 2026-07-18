// Dashboard header: title, the current active login, "updated Xm ago", and the
// global Refresh button (force-refreshes usage past the cache).

import type { CurrentResult } from '../lib/types';
import { updatedAgo } from '../lib/format';

function currentLine(current: CurrentResult | null): string {
  if (!current) return 'loading…';
  if (!current.loggedIn) return 'not logged in';
  if (!current.saved) {
    return `current login unsaved · ${current.liveSubscription ?? 'unknown'}`;
  }
  const e = current.entry;
  if (!e) return 'logged in';
  return `current: ${e.name} · ${e.subscription ?? 'unknown'} · ${e.email ?? 'no profile'}`;
}

export function Header({
  current,
  lastFetchedAt,
  now,
  refreshing,
  onRefresh,
  onAdd,
}: {
  current: CurrentResult | null;
  lastFetchedAt: number | null;
  now: number;
  refreshing: boolean;
  onRefresh: () => void;
  onAdd: () => void;
}) {
  return (
    <header className="header">
      <div className="header-top">
        <h1>claude-token</h1>
        <div className="header-actions">
          {lastFetchedAt ? (
            <span className="muted updated">updated {updatedAgo(lastFetchedAt, now)}</span>
          ) : null}
          <button onClick={onAdd}>Add account</button>
          <button className="refresh" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>
      <div className="header-current muted">{currentLine(current)}</div>
    </header>
  );
}
