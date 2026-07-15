// Single source of truth for presentation. Every command renders tokens through
// these helpers, so how a token is described is decided in exactly one place.
// Inputs are the display-safe rows produced by service.ts (subscription/email may
// be null; the display fallbacks live here).

import type { EntryRow } from './types.js';

const SUB_WIDTH = 5;

// Subscription tier string, with a display fallback. e.g. "max" / "pro" / "unknown".
export function subscriptionLabel(subscription: string | null): string {
  return subscription || 'unknown';
}

// Account email, or a marker for entries saved without a profile.
export function accountLabel(email: string | null): string {
  return email || '(no profile)';
}

// Relative age of a stored token, e.g. "saved 2h ago". The long-lived refresh
// token keeps a saved token usable, so age (not access-token expiry) is what
// matters; this is the canonical right-hand status for any saved token.
export function savedStatus(savedAt: number | null): string {
  if (!savedAt) return 'saved time unknown';
  const abs = Date.now() - savedAt;
  const mins = Math.round(abs / 60000);
  if (mins < 1) return 'saved just now';
  if (mins < 60) return `saved ${mins}m ago`;
  if (abs < 48 * 3600000) return `saved ${Math.round(abs / 3600000)}h ago`;
  return `saved ${Math.round(abs / 86400000)}d ago`;
}

// One-line description of a saved token row: "name  sub  email  saved Xago".
export function describeEntry(row: EntryRow): string {
  return `${row.name}  ${subscriptionLabel(row.subscription)}  ${accountLabel(row.email)}  ${savedStatus(row.savedAt)}`;
}

// One aligned row of `list`. Reuses the shared labels so it can never drift from
// describeEntry.
export function entryRow(row: EntryRow, opts: { nameWidth: number; emailWidth: number }): string {
  const marker = row.active ? '*' : ' ';
  const sub = subscriptionLabel(row.subscription).padEnd(SUB_WIDTH);
  const email = accountLabel(row.email).padEnd(opts.emailWidth);
  return `${marker} ${String(row.index).padStart(2)}  ${row.name.padEnd(opts.nameWidth)}  ${sub}  ${email}  ${savedStatus(row.savedAt)}`;
}
