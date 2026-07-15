// Single source of truth for presentation. Every command renders tokens through
// these helpers, so how a token is described is decided in exactly one place.

const SUB_WIDTH = 5;

// Subscription tier of a token's oauth blob, e.g. "max" / "pro".
export function subscriptionLabel(oauth) {
  return oauth?.subscriptionType || 'unknown';
}

// Account email captured with the token, or a marker prompting a re-add for
// entries saved before profiles were captured.
export function accountLabel(entry) {
  return entry.account?.oauthAccount?.emailAddress || '(no profile)';
}

// Relative age of a stored token, e.g. "saved 2h ago". The long-lived refresh
// token keeps a saved token usable, so age (not access-token expiry) is what
// matters; this is the canonical right-hand status for any saved token.
export function savedStatus(savedAt) {
  if (!savedAt) return 'saved time unknown';
  const abs = Date.now() - savedAt;
  const mins = Math.round(abs / 60000);
  if (mins < 1) return 'saved just now';
  if (mins < 60) return `saved ${mins}m ago`;
  if (abs < 48 * 3600000) return `saved ${Math.round(abs / 3600000)}h ago`;
  return `saved ${Math.round(abs / 86400000)}d ago`;
}

// One-line description of a saved token: "name  sub  email  saved Xago".
export function describeEntry(entry) {
  return `${entry.name}  ${subscriptionLabel(entry.oauth)}  ${accountLabel(entry)}  ${savedStatus(entry.savedAt)}`;
}

// One row of `list`, aligned. Reuses the shared labels so it can never drift
// from describeEntry.
export function entryRow(entry, { index, active, nameWidth, emailWidth }) {
  const marker = active ? '*' : ' ';
  const sub = subscriptionLabel(entry.oauth).padEnd(SUB_WIDTH);
  const email = accountLabel(entry).padEnd(emailWidth);
  return `${marker} ${String(index).padStart(2)}  ${entry.name.padEnd(nameWidth)}  ${sub}  ${email}  ${savedStatus(entry.savedAt)}`;
}
