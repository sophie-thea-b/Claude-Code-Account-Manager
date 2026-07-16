// One token card: identity line (active dot, name, tier · email, Switch/Active),
// then its usage. Usage has three shapes: still loading (no result yet), an
// unavailable token (red reason line), or the 5h/weekly (+ Opus/Sonnet) bars.

import type { EntryRow, UsageEntryResult } from '../lib/types';
import { UsageBar } from './UsageBar';

export function TokenCard({
  entry,
  usage,
  now,
  switching,
  onSwitch,
}: {
  entry: EntryRow;
  usage: UsageEntryResult | undefined;
  now: number;
  switching: boolean;
  onSwitch: (name: string) => void;
}) {
  const active = usage?.active ?? entry.active;
  const subscription = usage?.subscription ?? entry.subscription;
  const email = usage?.email ?? entry.email;
  const report = usage?.report ?? null;

  return (
    <div className={`card${active ? ' active' : ''}${usage?.unavailable ? ' unavailable' : ''}`}>
      <div className="card-head">
        <span className="card-name">
          {active ? <span className="dot" aria-label="active" /> : null}
          {entry.name}
        </span>
        <span className="card-meta muted">
          {subscription ?? 'unknown'} · {email ?? 'no profile'}
        </span>
        {active ? (
          <span className="badge">Active</span>
        ) : (
          <button className="switch" disabled={switching} onClick={() => onSwitch(entry.name)}>
            {switching ? 'Switching…' : 'Switch'}
          </button>
        )}
      </div>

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
