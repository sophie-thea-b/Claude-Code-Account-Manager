// One token card: identity line (active dot, name, tier · email · last used),
// Switch/Active plus rename/delete actions, then its usage. Rename swaps the
// name for an inline input; delete asks via an inline confirm strip. Usage has
// three shapes: still loading (no result yet), an unavailable token (red reason
// line), or the 5h/weekly (+ Opus/Sonnet) bars.

import { useState } from 'react';
import type { EntryRow, UsageEntryResult } from '../lib/types';
import { lastUsedLabel } from '../lib/format';
import { UsageBar } from './UsageBar';

export function TokenCard({
  entry,
  usage,
  now,
  switching,
  onSwitch,
  onRename,
  onRemove,
}: {
  entry: EntryRow;
  usage: UsageEntryResult | undefined;
  now: number;
  switching: boolean;
  onSwitch: (name: string) => void;
  onRename: (name: string, newName: string) => void;
  onRemove: (name: string) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(entry.name);
  const [confirming, setConfirming] = useState(false);

  const active = usage?.active ?? entry.active;
  const subscription = usage?.subscription ?? entry.subscription;
  const email = usage?.email ?? entry.email;
  const report = usage?.report ?? null;

  const cancelRename = () => {
    setRenaming(false);
    setDraft(entry.name);
  };
  const submitRename = () => {
    const next = draft.trim();
    setRenaming(false);
    if (next && next !== entry.name) onRename(entry.name, next);
  };

  return (
    <div className={`card${active ? ' active' : ''}${usage?.unavailable ? ' unavailable' : ''}`}>
      <div className="card-head">
        {renaming ? (
          <input
            className="rename-input"
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitRename();
              if (e.key === 'Escape') cancelRename();
            }}
            onBlur={cancelRename}
          />
        ) : (
          <span className="card-name">
            {active ? <span className="dot" aria-label="active" /> : null}
            {entry.name}
          </span>
        )}
        <span className="card-meta muted">
          {subscription ?? 'unknown'} · {email ?? 'no profile'} ·{' '}
          <span title={entry.lastUsedAt ? new Date(entry.lastUsedAt).toLocaleString() : undefined}>
            {lastUsedLabel(entry.lastUsedAt, now)}
          </span>
        </span>
        <span className="card-buttons">
          {active ? (
            <span className="badge">Active</span>
          ) : (
            <button className="switch" disabled={switching} onClick={() => onSwitch(entry.name)}>
              {switching ? 'Switching…' : 'Switch'}
            </button>
          )}
          <button
            className="ghost"
            onClick={() => {
              setConfirming(false);
              setDraft(entry.name);
              setRenaming(true);
            }}
          >
            Rename
          </button>
          <button className="ghost danger" onClick={() => setConfirming(true)}>
            Delete
          </button>
        </span>
      </div>

      {confirming ? (
        <div className="confirm">
          <span>Forget this saved login? The account itself stays signed in.</span>
          <button className="ghost danger" onClick={() => onRemove(entry.name)}>
            Delete
          </button>
          <button className="ghost" onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      ) : null}

      {!usage ? (
        <div className="usage-note muted">loading usage…</div>
      ) : usage.unavailable ? (
        <div className="usage-note unavailable-text">
          ⚠ unavailable{usage.reason ? ` — ${usage.reason}` : ''}
        </div>
      ) : report ? (
        <div className="usage">
          <UsageBar label="5-hour" window={report.fiveHour} tone="tone-5h" now={now} />
          <UsageBar label="Weekly" window={report.sevenDay} tone="tone-wk" now={now} />
          {report.sevenDayOpus ? (
            <UsageBar label="Opus" window={report.sevenDayOpus} tone="tone-opus" now={now} />
          ) : null}
          {report.sevenDaySonnet ? (
            <UsageBar label="Sonnet" window={report.sevenDaySonnet} tone="tone-sonnet" now={now} />
          ) : null}
        </div>
      ) : (
        <div className="usage-note muted">no usage</div>
      )}
    </div>
  );
}
