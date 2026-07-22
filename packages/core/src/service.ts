// Application service: the orchestration layer shared by every front-end. It
// composes the gateways (credentials, account) and the token store, performs the
// switch/add/remove/rename operations, and returns plain, display-safe data
// objects. It does NOT print — that is the front-end's job (src/commands.ts for
// the CLI). Keeping orchestration here lets the CLI and a future GUI share one
// code path. Returned objects carry no secrets (no access/refresh tokens): only
// name, index, subscription tier, email, savedAt, and operation flags.

import { getCurrentOauth, applyOauth, backupCredentials } from './credentials.js';
import { getAccountProfile, applyAccountProfile } from './account.js';
import {
  loadStore,
  saveStore,
  indexOfCurrent,
  resolveRef,
  upsert,
  touchLastUsed,
  syncEntry,
  removeAt,
  rename,
  updateEntryOauth,
} from './store.js';
import { getUsage, refreshAccessToken, UsageError } from './usage.js';
import { beginLogin, exchangeCode, fetchProfile, type LoginSession } from './oauth.js';
import { BACKUP_DIR } from './config.js';
import { CliError } from './errors.js';
import type {
  LiveSnapshot,
  CapturedSnapshot,
  Store,
  StoreEntry,
  OAuthBlob,
  EntryRow,
  UsageReport,
} from './types.js';

export interface ListResult {
  entries: EntryRow[];
  activeIndex: number;
  currentUnsaved: boolean;
}

export interface CurrentResult {
  loggedIn: boolean;
  saved: boolean;
  entry: EntryRow | null;
  liveSubscription: string | null;
}

export interface RegisterResult {
  created: boolean;
  // True when the live account was already saved (under `name`); nothing changed.
  alreadyRegistered: boolean;
  name: string;
  subscription: string | null;
  email: string | null;
}

export interface SwapResult {
  name: string;
  subscription: string | null;
  email: string | null;
  hadProfile: boolean;
  alreadyActive: boolean;
  outgoingUnsaved: boolean;
  backupDir: string | null;
}

export interface RemoveResult {
  name: string;
}

export interface RenameResult {
  previous: string;
  newName: string;
}

// Snapshot the live login: the token plus the cached account profile (email/org)
// Claude Code shows in /status. Both must move together for a clean switch.
// oauth is null when not logged in.
function peekCurrent(): LiveSnapshot {
  return { oauth: getCurrentOauth(), account: getAccountProfile() };
}

function captureCurrent(): CapturedSnapshot {
  const snapshot = peekCurrent();
  if (!snapshot.oauth) {
    throw new CliError('current credentials have no subscription login (you are not logged in)');
  }
  return { oauth: snapshot.oauth, account: snapshot.account };
}

// Reduce a stored entry to a display-safe row. subscription/email are raw values
// or null; the presentation fallbacks ("unknown", "(no profile)") live in format.ts.
function toRow(entry: StoreEntry, index: number, active: boolean): EntryRow {
  return {
    name: entry.name,
    index,
    active,
    subscription: entry.oauth?.subscriptionType ?? null,
    email: entry.account?.oauthAccount?.emailAddress ?? null,
    savedAt: entry.savedAt ?? null,
    lastUsedAt: entry.lastUsedAt ?? null,
  };
}

// All saved tokens as display rows, plus which one (if any) is the active login.
export function listEntries(): ListResult {
  const store = loadStore();
  const activeIndex = store.tokens.length ? indexOfCurrent(store, peekCurrent()) : -1;
  const entries = store.tokens.map((entry, index) => toRow(entry, index, index === activeIndex));
  return { entries, activeIndex, currentUnsaved: entries.length > 0 && activeIndex === -1 };
}

// The active login: logged-in status, whether it matches a saved token, and the
// matching row (or the live subscription tier when unsaved).
export function currentLogin(): CurrentResult {
  const live = peekCurrent();
  if (!live.oauth) {
    return { loggedIn: false, saved: false, entry: null, liveSubscription: null };
  }
  const store = loadStore();
  const index = indexOfCurrent(store, live);
  if (index === -1) {
    return {
      loggedIn: true,
      saved: false,
      entry: null,
      liveSubscription: live.oauth.subscriptionType ?? null,
    };
  }
  return {
    loggedIn: true,
    saved: true,
    entry: toRow(store.tokens[index], index, true),
    liveSubscription: null,
  };
}

// Register the current live login in the store under a name. Identity matching
// keeps one entry per account: if the live account is already saved under a
// different name, report that instead of duplicating; under the same name it
// re-snapshots in place.
export function registerCurrent(name: string | undefined): RegisterResult {
  if (!name) throw new CliError('usage: claude-token register <name>');
  const snapshot = captureCurrent();
  const store = loadStore();
  const now = Date.now();
  const existing = indexOfCurrent(store, snapshot);
  if (existing !== -1 && store.tokens[existing].name !== name) {
    const entry = store.tokens[existing];
    return {
      created: false,
      alreadyRegistered: true,
      name: entry.name,
      subscription: entry.oauth?.subscriptionType ?? null,
      email: entry.account?.oauthAccount?.emailAddress ?? null,
    };
  }
  const { index, created } = upsert(store, name, snapshot, now);
  // The snapshot is the live login, so the entry is in use right now.
  touchLastUsed(store, index, now);
  saveStore(store);
  return {
    created,
    alreadyRegistered: false,
    name,
    subscription: snapshot.oauth.subscriptionType ?? null,
    email: snapshot.account?.oauthAccount?.emailAddress ?? null,
  };
}

// Switch the active login to the token referenced by name or index.
export function swapTo(ref: string | undefined): SwapResult {
  const store = loadStore();
  const target = resolveRef(store, ref);
  const live = peekCurrent();
  const outgoing = indexOfCurrent(store, live);

  const info = {
    name: target.entry.name,
    subscription: target.entry.oauth?.subscriptionType ?? null,
    email: target.entry.account?.oauthAccount?.emailAddress ?? null,
    hadProfile: !!target.entry.account,
  };

  const now = Date.now();

  if (outgoing === target.index) {
    // Same account: still sync the stored entry so tokens Claude Code rotated
    // while this account was active are not left stale.
    syncEntry(store, outgoing, live, now);
    touchLastUsed(store, outgoing, now);
    saveStore(store);
    return { ...info, alreadyActive: true, outgoingUnsaved: false, backupDir: null };
  }

  backupCredentials(new Date().toISOString());

  // Capture the outgoing account's latest live token and profile before
  // overwriting, so anything Claude Code rotated while it was active is kept.
  let outgoingUnsaved = false;
  if (outgoing !== -1) {
    syncEntry(store, outgoing, live, now);
    touchLastUsed(store, outgoing, now);
  } else if (live.oauth) {
    outgoingUnsaved = true;
  }

  applyOauth(target.entry.oauth);
  if (target.entry.account) {
    applyAccountProfile(target.entry.account);
  }
  touchLastUsed(store, target.index, now);
  saveStore(store);

  return { ...info, alreadyActive: false, outgoingUnsaved, backupDir: BACKUP_DIR };
}

export interface LoginResult {
  created: boolean;
  name: string;
  // Set when the account was already saved under a different name; `name` then
  // reports that existing entry, which was updated instead of duplicated.
  alreadySavedAs: boolean;
  subscription: string | null;
  email: string | null;
}

// Begin a browser sign-in. The caller opens `url` and holds the session (PKCE
// secrets) in memory for completeLogin; nothing is persisted or printed here.
export function startLogin(): LoginSession {
  return beginLogin();
}

// Complete a browser sign-in: exchange the pasted code, fetch the account's
// identity, and save it as a named token. The live Claude Code login is never
// read or written, so there is nothing to sync, back up, or restart.
export async function completeLogin(
  name: string | undefined,
  pasted: string,
  session: LoginSession,
): Promise<LoginResult> {
  if (!name) throw new CliError('usage: claude-token new <name>');
  const oauth = await exchangeCode(pasted, session);
  const { profile, subscriptionType, rateLimitTier } = await fetchProfile(oauth.accessToken);
  if (subscriptionType) oauth.subscriptionType = subscriptionType;
  if (rateLimitTier) oauth.rateLimitTier = rateLimitTier;

  const store = loadStore();
  const now = Date.now();
  const info = {
    subscription: oauth.subscriptionType ?? null,
    email: profile?.oauthAccount?.emailAddress ?? null,
  };

  // Same account already saved under another name: update that entry in place.
  const match = indexOfCurrent(store, { oauth, account: profile });
  if (match !== -1 && store.tokens[match].name !== name) {
    syncEntry(store, match, { oauth, account: profile }, now);
    saveStore(store);
    return { ...info, created: false, alreadySavedAs: true, name: store.tokens[match].name };
  }

  const { created } = upsert(store, name, { oauth, account: profile }, now);
  saveStore(store);
  return { ...info, created, alreadySavedAs: false, name };
}

export function removeEntry(ref: string | undefined): RemoveResult {
  const store = loadStore();
  const target = resolveRef(store, ref);
  removeAt(store, target.index);
  saveStore(store);
  return { name: target.entry.name };
}

export function renameEntry(ref: string | undefined, newName: string | undefined): RenameResult {
  if (!ref || !newName) throw new CliError('usage: claude-token rename <name|index> <new-name>');
  const store = loadStore();
  const target = resolveRef(store, ref);
  const previous = rename(store, target.index, newName);
  saveStore(store);
  return { previous, newName };
}

export interface UsageEntryResult {
  name: string;
  index: number;
  active: boolean;
  subscription: string | null;
  email: string | null;
  report: UsageReport | null;
  unavailable: boolean;
  reason: string | null;
  refreshed: boolean; // whether we rotated this token to read usage
}

const EXPIRY_SKEW_MS = 60_000;

function isExpired(oauth: OAuthBlob | null | undefined): boolean {
  if (!oauth || typeof oauth.expiresAt !== 'number') return false;
  return Date.now() >= oauth.expiresAt - EXPIRY_SKEW_MS;
}

// Stable per-account cache key so token rotation doesn't bust the usage cache.
function cacheKeyFor(entry: StoreEntry): string {
  return entry.account?.oauthAccount?.accountUuid || `name:${entry.name}`;
}

function reasonFor(e: UsageError): string {
  switch (e.code) {
    case 'rate-limited':
      return 'rate limited — try again shortly';
    case 'unauthorized':
      return 'login expired — switch to it in Claude Code, then re-add';
    case 'forbidden':
      return 'token lacks usage permission';
    case 'network':
      return 'network error';
    default:
      return e.message || 'usage unavailable';
  }
}

// Refresh a stored entry's tokens and persist them. For the active login, also
// write the rotated tokens back to the live credentials so Claude Code stays in
// sync. Returns true if a refresh happened.
async function refreshEntry(
  store: Store,
  entry: StoreEntry,
  index: number,
  active: boolean,
): Promise<boolean> {
  const rt = entry.oauth?.refreshToken;
  if (!rt) return false;
  const tokens = await refreshAccessToken(rt);
  const patch: Partial<OAuthBlob> = {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
  };
  if (tokens.expiresAt !== null) patch.expiresAt = tokens.expiresAt;
  updateEntryOauth(store, index, patch);
  saveStore(store);
  if (active) applyOauth(store.tokens[index].oauth);
  return true;
}

async function reportFor(
  store: Store,
  entry: StoreEntry,
  index: number,
  activeIndex: number,
  refreshIfExpired: boolean,
  force: boolean,
): Promise<UsageEntryResult> {
  const active = index === activeIndex;
  const base = {
    name: entry.name,
    index,
    active,
    subscription: entry.oauth?.subscriptionType ?? null,
    email: entry.account?.oauthAccount?.emailAddress ?? null,
  };
  const fail = (reason: string, refreshed = false): UsageEntryResult => ({
    ...base,
    report: null,
    unavailable: true,
    reason,
    refreshed,
  });

  // Prefer Claude Code's live token for the active login — it keeps it fresh, and
  // refreshing it ourselves would rotate the token out from under Claude Code.
  let accessToken = active
    ? (getCurrentOauth()?.accessToken ?? entry.oauth?.accessToken)
    : entry.oauth?.accessToken;
  let refreshed = false;

  // Proactively refresh only dormant (non-active) tokens that are clearly expired.
  if (!active && refreshIfExpired && isExpired(entry.oauth)) {
    try {
      refreshed = await refreshEntry(store, entry, index, active);
      if (refreshed) accessToken = store.tokens[index].oauth.accessToken;
    } catch {
      // Ignore; the fetch below will surface the failure as unavailable.
    }
  }

  if (!accessToken) return fail('no access token saved', refreshed);

  const cacheKey = cacheKeyFor(entry);
  try {
    const report = await getUsage({ accessToken, cacheKey, force });
    return { ...base, report, unavailable: false, reason: null, refreshed };
  } catch (err) {
    const e = err as UsageError;
    // One reactive refresh attempt if the token was rejected.
    if (e.code === 'unauthorized' && refreshIfExpired && entry.oauth?.refreshToken) {
      try {
        refreshed = (await refreshEntry(store, entry, index, active)) || refreshed;
        const token = store.tokens[index].oauth.accessToken;
        if (!token) return fail('no access token saved', refreshed);
        const report = await getUsage({ accessToken: token, cacheKey, force: true });
        return { ...base, report, unavailable: false, reason: null, refreshed };
      } catch (err2) {
        return fail(reasonFor(err2 as UsageError), refreshed);
      }
    }
    return fail(reasonFor(e), refreshed);
  }
}

// Usage for one saved token (by name or index).
export async function usageForEntry(
  ref: string | undefined,
  opts: { refreshIfExpired?: boolean; force?: boolean } = {},
): Promise<UsageEntryResult> {
  const store = loadStore();
  const target = resolveRef(store, ref);
  const activeIndex = indexOfCurrent(store, peekCurrent());
  return reportFor(
    store,
    target.entry,
    target.index,
    activeIndex,
    opts.refreshIfExpired ?? true,
    opts.force ?? false,
  );
}

// Usage for every saved token. Queries sequentially to stagger requests against
// the throttled endpoint; individual failures degrade to `unavailable`. `force`
// bypasses the per-account cache (used by the menu's manual refresh).
export async function usageForAll(
  opts: { refreshIfExpired?: boolean; force?: boolean } = {},
): Promise<UsageEntryResult[]> {
  const store = loadStore();
  const activeIndex = indexOfCurrent(store, peekCurrent());
  const refreshIfExpired = opts.refreshIfExpired ?? true;
  const force = opts.force ?? false;
  const results: UsageEntryResult[] = [];
  for (let i = 0; i < store.tokens.length; i++) {
    results.push(await reportFor(store, store.tokens[i], i, activeIndex, refreshIfExpired, force));
  }
  return results;
}
