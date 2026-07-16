// One usage window (5-hour or weekly) as a labeled line. An active window shows
// "<label>  <bar> <pct>%  ·  resets <time>". A null window is a working account
// whose rolling window has not started yet (it begins on the first message after
// a reset), shown as "0%  ·  not started" — distinct from an unavailable token,
// which never reaches here (the row shows a red error line instead).

import { Text } from 'ink';
import type { UsageWindow } from '../../core/types.js';
import { bar, countdown } from '../format.js';

export function UsageBit({
  label,
  window,
  color,
  now,
}: {
  label: string;
  window: UsageWindow | null;
  color: string;
  now: number;
}) {
  if (!window) {
    return (
      <Text>
        {label}  <Text color={color}>{bar(0)}</Text> {'  0'}%  ·  <Text dimColor>not started</Text>
      </Text>
    );
  }
  const pct = Math.round(window.utilization);
  return (
    <Text>
      {label}  <Text color={color}>{bar(pct)}</Text> {String(pct).padStart(3)}%  ·  resets{' '}
      {countdown(window.resetsAt, now)}
    </Text>
  );
}
