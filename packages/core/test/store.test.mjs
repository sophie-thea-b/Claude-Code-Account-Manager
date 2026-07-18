// Offline tests for the store's lookup and mutation logic, especially the
// identity-matching invariant: a live login matches a stored entry by the stable
// accountUuid first (Claude Code rotates tokens during use), falling back to
// token equality only for entries saved without a profile. Everything here runs
// against in-memory Store objects; no disk access.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  indexOfCurrent,
  resolveRef,
  upsert,
  touchLastUsed,
  syncEntry,
  removeAt,
  rename,
  updateEntryOauth,
} from '../dist/store.js';
import { CliError } from '../dist/errors.js';

function oauthFor(tag, n = 0) {
  return {
    accessToken: `access-${tag}-${n}`,
    refreshToken: `refresh-${tag}-${n}`,
    subscriptionType: 'max',
    scopes: ['user:inference'],
  };
}

function profileFor(tag) {
  return {
    oauthAccount: { accountUuid: `uuid-${tag}`, emailAddress: `${tag}@example.com` },
    userID: `user-${tag}`,
  };
}

function entryFor(name, tag, { profile = true, n = 0 } = {}) {
  return {
    name,
    oauth: oauthFor(tag, n),
    account: profile ? profileFor(tag) : null,
    savedAt: 1_700_000_000_000,
  };
}

test('indexOfCurrent matches by accountUuid even when both tokens rotated', () => {
  const store = { tokens: [entryFor('a', 'a'), entryFor('b', 'b')] };
  const live = { oauth: oauthFor('b', 7), account: profileFor('b') };
  assert.equal(indexOfCurrent(store, live), 1);
});

test('indexOfCurrent prefers uuid identity over token equality', () => {
  // Live tokens equal entry 0's, but the live profile is entry 1's account.
  const store = { tokens: [entryFor('a', 'a'), entryFor('b', 'b')] };
  const live = { oauth: oauthFor('a', 0), account: profileFor('b') };
  assert.equal(indexOfCurrent(store, live), 1);
});

test('profileless entries fall back to refresh-token equality', () => {
  const store = { tokens: [entryFor('p', 'p', { profile: false })] };
  const live = {
    oauth: { accessToken: 'access-p-9', refreshToken: 'refresh-p-0' },
    account: null,
  };
  assert.equal(indexOfCurrent(store, live), 0);
});

test('profileless entries fall back to access-token equality when refresh is absent', () => {
  const store = { tokens: [entryFor('p', 'p', { profile: false })] };
  const live = { oauth: { accessToken: 'access-p-0' }, account: null };
  assert.equal(indexOfCurrent(store, live), 0);
});

test('a fully rotated profileless login no longer matches', () => {
  const store = { tokens: [entryFor('p', 'p', { profile: false })] };
  const live = { oauth: oauthFor('p', 3), account: null };
  assert.equal(indexOfCurrent(store, live), -1);
});

test('indexOfCurrent returns -1 for null or logged-out snapshots', () => {
  const store = { tokens: [entryFor('a', 'a')] };
  assert.equal(indexOfCurrent(store, null), -1);
  assert.equal(indexOfCurrent(store, { oauth: null, account: null }), -1);
  assert.equal(indexOfCurrent(store, { oauth: oauthFor('x'), account: profileFor('x') }), -1);
});

test('resolveRef accepts a name or a numeric index', () => {
  const store = { tokens: [entryFor('a', 'a'), entryFor('b', 'b')] };
  assert.equal(resolveRef(store, 'b').index, 1);
  assert.equal(resolveRef(store, '0').entry.name, 'a');
});

test('resolveRef rejects missing, unknown, and out-of-range refs with CliError', () => {
  const store = { tokens: [entryFor('a', 'a')] };
  assert.throws(() => resolveRef(store, undefined), CliError);
  assert.throws(
    () => resolveRef(store, 'nope'),
    (e) => e instanceof CliError && /no saved token named 'nope'/.test(e.message),
  );
  assert.throws(
    () => resolveRef(store, '5'),
    (e) => e instanceof CliError && /out of range/.test(e.message),
  );
});

test('upsert creates on a new name and replaces on an existing one', () => {
  const store = { tokens: [] };
  const first = upsert(store, 'work', { oauth: oauthFor('a'), account: profileFor('a') }, 1000);
  assert.equal(first.created, true);
  const second = upsert(store, 'work', { oauth: oauthFor('a', 2), account: profileFor('a') }, 2000);
  assert.equal(second.created, false);
  assert.equal(store.tokens.length, 1);
  assert.equal(store.tokens[0].oauth.accessToken, 'access-a-2');
  assert.equal(store.tokens[0].savedAt, 2000);
});

test('upsert preserves lastUsedAt when replacing and reports the index', () => {
  const store = { tokens: [entryFor('a', 'a'), entryFor('b', 'b')] };
  touchLastUsed(store, 1, 4000);
  const replaced = upsert(store, 'b', { oauth: oauthFor('b', 2), account: profileFor('b') }, 5000);
  assert.equal(replaced.index, 1);
  assert.equal(store.tokens[1].lastUsedAt, 4000);
  const added = upsert(store, 'c', { oauth: oauthFor('c'), account: profileFor('c') }, 5000);
  assert.equal(added.index, 2);
  assert.equal(store.tokens[2].lastUsedAt, undefined);
});

test('upsert stores a deep copy, not the live snapshot object', () => {
  const store = { tokens: [] };
  const snapshot = { oauth: oauthFor('a'), account: profileFor('a') };
  upsert(store, 'work', snapshot, 1000);
  snapshot.oauth.accessToken = 'mutated';
  snapshot.account.oauthAccount.accountUuid = 'mutated';
  assert.equal(store.tokens[0].oauth.accessToken, 'access-a-0');
  assert.equal(store.tokens[0].account.oauthAccount.accountUuid, 'uuid-a');
});

test('syncEntry updates tokens but keeps the saved profile when the live one is absent', () => {
  const store = { tokens: [entryFor('a', 'a')] };
  syncEntry(store, 0, { oauth: oauthFor('a', 4), account: null }, 5000);
  assert.equal(store.tokens[0].oauth.accessToken, 'access-a-4');
  assert.equal(store.tokens[0].account.oauthAccount.accountUuid, 'uuid-a');
  assert.equal(store.tokens[0].savedAt, 5000);
});

test('syncEntry replaces the profile when the live snapshot has one', () => {
  const store = { tokens: [entryFor('a', 'a')] };
  syncEntry(store, 0, { oauth: oauthFor('a', 4), account: profileFor('a2') }, 5000);
  assert.equal(store.tokens[0].account.oauthAccount.accountUuid, 'uuid-a2');
});

test('rename rejects duplicates but allows renaming an entry to its own name', () => {
  const store = { tokens: [entryFor('a', 'a'), entryFor('b', 'b')] };
  assert.throws(
    () => rename(store, 1, 'a'),
    (e) => e instanceof CliError && /already exists/.test(e.message),
  );
  assert.equal(rename(store, 1, 'b'), 'b');
  assert.equal(rename(store, 1, 'c'), 'b');
  assert.equal(store.tokens[1].name, 'c');
});

test('removeAt splices out and returns the entry', () => {
  const store = { tokens: [entryFor('a', 'a'), entryFor('b', 'b')] };
  const removed = removeAt(store, 0);
  assert.equal(removed.name, 'a');
  assert.deepEqual(
    store.tokens.map((t) => t.name),
    ['b'],
  );
});

test('updateEntryOauth merges rotated tokens and preserves the rest of the blob', () => {
  const store = { tokens: [entryFor('a', 'a')] };
  updateEntryOauth(store, 0, { accessToken: 'new-acc', refreshToken: 'new-ref', expiresAt: 99 });
  const oauth = store.tokens[0].oauth;
  assert.equal(oauth.accessToken, 'new-acc');
  assert.equal(oauth.refreshToken, 'new-ref');
  assert.equal(oauth.expiresAt, 99);
  assert.equal(oauth.subscriptionType, 'max');
  assert.deepEqual(oauth.scopes, ['user:inference']);
});
