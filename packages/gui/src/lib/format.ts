// Pure display helpers for the dashboard. Mirrors the CLI's format.ts logic so
// the two front-ends read consistently; kept separate because the renderer is a
// browser bundle and cannot import the Node build.

export function pct(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

// Subscription tier with a display fallback, e.g. "max" / "team" / "unknown".
export function subscriptionLabel(subscription: string | null): string {
  return subscription || 'unknown';
}

// Time until an ISO reset timestamp, relative to nowMs: "2h 14m", "3d 4h",
// "45m", "<1m", or "now" once it has passed. "?" if unparseable.
export function countdown(resetsAt: string, nowMs: number): string {
  const target = Date.parse(resetsAt);
  if (Number.isNaN(target)) return '?';
  let secs = Math.floor((target - nowMs) / 1000);
  if (secs <= 0) return 'now';
  const days = Math.floor(secs / 86400);
  secs -= days * 86400;
  const hours = Math.floor(secs / 3600);
  secs -= hours * 3600;
  const mins = Math.floor(secs / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return '<1m';
}

// When the entry was last the active login. "never used" is accurate for
// accounts added via the browser sign-in and not yet switched to.
export function lastUsedLabel(lastUsedAt: number | null, nowMs: number): string {
  if (!lastUsedAt) return 'never used';
  const abs = Math.max(0, nowMs - lastUsedAt);
  const mins = Math.round(abs / 60000);
  if (mins < 1) return 'used just now';
  if (mins < 60) return `used ${mins}m ago`;
  if (abs < 48 * 3600000) return `used ${Math.round(abs / 3600000)}h ago`;
  return `used ${Math.round(abs / 86400000)}d ago`;
}

// Relative age of the last usage fetch: "just now", "45s ago", "2m ago", "1h ago".
export function updatedAgo(fetchedAt: number, nowMs: number): string {
  const secs = Math.max(0, Math.floor((nowMs - fetchedAt) / 1000));
  if (secs < 10) return 'just now';
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}
