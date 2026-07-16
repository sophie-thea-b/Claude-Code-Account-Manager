// One usage window (5-hour, weekly, Opus, Sonnet) as a labeled row: a filled bar
// plus percent and a live reset countdown. A null window is a working account
// whose rolling window has not started since its reset, shown as 0% + "not
// started" (an unavailable token never reaches here; the card shows a red line).

import type { UsageWindow } from '../lib/types';
import { pct, countdown } from '../lib/format';

export function UsageBar({
  label,
  window,
  tone,
  now,
}: {
  label: string;
  window: UsageWindow | null;
  tone: string;
  now: number;
}) {
  const started = window !== null;
  const value = started ? pct(window.utilization) : 0;
  return (
    <div className="usage-row">
      <span className="usage-label">{label}</span>
      <div className="bar">
        <div className={`fill ${tone}`} style={{ width: `${value}%` }} />
      </div>
      <span className="usage-pct">{value}%</span>
      <span className={`usage-reset${started ? '' : ' muted'}`}>
        {started ? `resets in ${countdown(window.resetsAt, now)}` : 'not started'}
      </span>
    </div>
  );
}
