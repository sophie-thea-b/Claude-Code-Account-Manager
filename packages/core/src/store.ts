// Token repository. The only module that knows the store's on-disk shape and
// owns all token lookups/mutations. A token entry is
// { name, oauth, account, savedAt } where account is { oauthAccount, userID } or null.

import fs from 'node:fs';
import { STORE_DIR, STORE_PATH } from './config.js';
import { readJson, writeJson, exists, clone } from './json.js';
import { CliError } from './errors.js';
import type { Store, StoreEntry, LiveSnapshot, CapturedSnapshot, OAuthBlob } from './types.js';

export function loadStore(): Store {
  if (!exists(STORE_PATH)) return { tokens: [] };
  const store = readJson<Store>(STORE_PATH);
  if (!Array.isArray(store.tokens)) store.tokens = [];
  return store;
}

export function saveStore(store: Store): void {
  fs.mkdirSync(STORE_DIR, { recursive: true });
  writeJson(STORE_PATH, store);
}

// Index of the stored entry matching a live login snapshot { oauth, account }.
// Matches by stable account identity (accountUuid) first, since Claude Code
// rotates both access and refresh tokens during use; token equality is only a
// fallback for entries saved without a profile.
export function indexOfCurrent(store: Store, snapshot: LiveSnapshot | null): number {
  if (!snapshot) return -1;
  const uuid = snapshot.account?.oauthAccount?.accountUuid;
  if (uuid) {
    const byUuid = store.tokens.findIndex((t) => t.account?.oauthAccount?.accountUuid === uuid);
    if (byUuid !== -1) return byUuid;
  }
  const oauth = snapshot.oauth;
  if (!oauth) return -1;
  return store.tokens.findIndex(
    (t) =>
      (!!oauth.refreshToken && t.oauth?.refreshToken === oauth.refreshToken) ||
      (!!oauth.accessToken && t.oauth?.accessToken === oauth.accessToken),
  );
}

// Resolve a CLI argument that is either a name or a numeric index to an entry.
export function resolveRef(store: Store, arg: string | undefined): { entry: StoreEntry; index: number } {
  if (arg === undefined || arg === '') throw new CliError('missing token name or index');
  if (/^\d+$/.test(arg)) {
    const index = Number(arg);
    if (index < 0 || index >= store.tokens.length) {
      throw new CliError(`index ${index} out of range (have ${store.tokens.length} token(s))`);
    }
    return { entry: store.tokens[index], index };
  }
  const index = store.tokens.findIndex((t) => t.name === arg);
  if (index === -1) throw new CliError(`no saved token named '${arg}' (run "claude-token list")`);
  return { entry: store.tokens[index], index };
}

// Create or replace the entry named `name` with a snapshot { oauth, account }.
// Replacing keeps the entry's lastUsedAt; a fresh snapshot does not mean "used".
export function upsert(
  store: Store,
  name: string,
  snapshot: CapturedSnapshot,
  savedAt: number,
): { entry: StoreEntry; index: number; created: boolean } {
  const entry: StoreEntry = {
    name,
    oauth: clone(snapshot.oauth),
    account: snapshot.account ? clone(snapshot.account) : null,
    savedAt,
  };
  const existing = store.tokens.findIndex((t) => t.name === name);
  const created = existing === -1;
  if (created) {
    store.tokens.push(entry);
  } else {
    entry.lastUsedAt = store.tokens[existing].lastUsedAt;
    store.tokens[existing] = entry;
  }
  return { entry, index: created ? store.tokens.length - 1 : existing, created };
}

// Stamp the moment an entry was (last) the active login.
export function touchLastUsed(store: Store, index: number, at: number): void {
  store.tokens[index].lastUsedAt = at;
}

// Refresh a stored entry's snapshot in place (used when switching away). Keeps a
// previously captured account profile if the live one cannot be read.
export function syncEntry(store: Store, index: number, snapshot: LiveSnapshot, savedAt: number): void {
  store.tokens[index].oauth = clone(snapshot.oauth) as OAuthBlob;
  if (snapshot.account) store.tokens[index].account = clone(snapshot.account);
  store.tokens[index].savedAt = savedAt;
}

export function removeAt(store: Store, index: number): StoreEntry {
  return store.tokens.splice(index, 1)[0];
}

export function rename(store: Store, index: number, newName: string): string {
  if (store.tokens.some((t, i) => t.name === newName && i !== index)) {
    throw new CliError(`a token named '${newName}' already exists`);
  }
  const previous = store.tokens[index].name;
  store.tokens[index].name = newName;
  return previous;
}

// Merge refreshed token fields into a stored entry's oauth blob, preserving the
// rest (subscriptionType, scopes). Used after a background token refresh.
export function updateEntryOauth(store: Store, index: number, patch: Partial<OAuthBlob>): void {
  Object.assign(store.tokens[index].oauth, patch);
}
