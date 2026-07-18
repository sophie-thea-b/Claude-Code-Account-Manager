// Single source of truth for presentation. Every command renders tokens through
// these helpers, so how a token is described is decided in exactly one place.
// Inputs are the display-safe rows produced by service.ts (subscription/email may
// be null; the display fallbacks live here).

import type { EntryRow, UsageWindow } from '@claude-token/core';

const SUB_WIDTH = 5;

// Subscription tier string, with a display fallback. e.g. "max" / "pro" / "unknown".
export function subscriptionLabel(subscription: string | null): string {
  return subscription || 'unknown';
}

// Account email, or a marker for entries saved without a profile.
export function accountLabel(email: string | null): string {
  return email || '(no profile)';
}

// Relative age, e.g. "2h ago" / "just now".
function ago(ts: number): string {
  const abs = Date.now() - ts;
  const mins = Math.round(abs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (abs < 48 * 3600000) return `${Math.round(abs / 3600000)}h ago`;
  return `${Math.round(abs / 86400000)}d ago`;
}

// Age of a stored token, e.g. "saved 2h ago". The long-lived refresh token
// keeps a saved token usable, so age (not access-token expiry) is what matters.
export function savedStatus(savedAt: number | null): string {
  return savedAt ? `saved ${ago(savedAt)}` : 'saved time unknown';
}

// When the entry was last the active login. "never used" is accurate for
// accounts added via the browser sign-in and not yet switched to.
export function lastUsedStatus(lastUsedAt: number | null): string {
  return lastUsedAt ? `used ${ago(lastUsedAt)}` : 'never used';
}

// One-line description of a saved token row: "name  sub  email  saved  used".
export function describeEntry(row: EntryRow): string {
  return `${row.name}  ${subscriptionLabel(row.subscription)}  ${accountLabel(row.email)}  ${savedStatus(row.savedAt)}  ${lastUsedStatus(row.lastUsedAt)}`;
}

// One aligned row of `list`. Reuses the shared labels so it can never drift from
// describeEntry.
export function entryRow(
  row: EntryRow,
  opts: { nameWidth: number; emailWidth: number; savedWidth: number },
): string {
  const marker = row.active ? '*' : ' ';
  const sub = subscriptionLabel(row.subscription).padEnd(SUB_WIDTH);
  const email = accountLabel(row.email).padEnd(opts.emailWidth);
  const saved = savedStatus(row.savedAt).padEnd(opts.savedWidth);
  return `${marker} ${String(row.index).padStart(2)}  ${row.name.padEnd(opts.nameWidth)}  ${sub}  ${email}  ${saved}  ${lastUsedStatus(row.lastUsedAt)}`;
}

// A text progress bar, e.g. "█████░░░░░".
export function bar(pct: number, width = 10): string {
  const clamped = Math.max(0, Math.min(100, pct));
  const filled = Math.round((clamped / 100) * width);
  return '█'.repeat(filled) + '░'.repeat(width - filled);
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

// Case-insensitive substring match for the menu's type-to-filter.
export function matchesQuery(name: string, query: string): boolean {
  return name.toLowerCase().includes(query.trim().toLowerCase());
}

// One usage window for non-interactive output. An active window shows
// "██████░░░░ 62%  resets in 2h 14m". A null window is a working account whose
// rolling window has not started yet (it begins on the first message after a
// reset), shown as 0% + "not started" — distinct from an unavailable token.
export function usageLine(window: UsageWindow | null, nowMs: number): string {
  if (!window) return `${bar(0)} ${'0'.padStart(3)}%  not started`;
  const pct = Math.round(window.utilization);
  return `${bar(pct)} ${String(pct).padStart(3)}%  resets in ${countdown(window.resetsAt, nowMs)}`;
}
