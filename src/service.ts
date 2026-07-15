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
  syncEntry,
  removeAt,
  rename,
} from './store.js';
import { BACKUP_DIR } from './config.js';
import { CliError } from './errors.js';
import type { LiveSnapshot, CapturedSnapshot, StoreEntry, EntryRow } from './types.js';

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

export interface AddResult {
  created: boolean;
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

// Snapshot the current live login and save/update it under a name.
export function addCurrent(name: string | undefined): AddResult {
  if (!name) throw new CliError('usage: claude-token add <name>');
  const snapshot = captureCurrent();
  const store = loadStore();
  const { created } = upsert(store, name, snapshot, Date.now());
  saveStore(store);
  return {
    created,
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

  if (outgoing === target.index) {
    // Same account: still sync the stored entry so tokens Claude Code rotated
    // while this account was active are not left stale.
    syncEntry(store, outgoing, live, Date.now());
    saveStore(store);
    return { ...info, alreadyActive: true, outgoingUnsaved: false, backupDir: null };
  }

  backupCredentials(new Date().toISOString());

  // Capture the outgoing account's latest live token and profile before
  // overwriting, so anything Claude Code rotated while it was active is kept.
  let outgoingUnsaved = false;
  if (outgoing !== -1) {
    syncEntry(store, outgoing, live, Date.now());
  } else if (live.oauth) {
    outgoingUnsaved = true;
  }

  applyOauth(target.entry.oauth);
  if (target.entry.account) {
    applyAccountProfile(target.entry.account);
  }
  saveStore(store);

  return { ...info, alreadyActive: false, outgoingUnsaved, backupDir: BACKUP_DIR };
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
