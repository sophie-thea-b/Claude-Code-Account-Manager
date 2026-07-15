// Command handlers: orchestrate the store, the credentials and account gateways,
// and the formatter. These hold no file-shape knowledge and no ad-hoc formatting.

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
import { subscriptionLabel, accountLabel, describeEntry, entryRow } from './format.js';
import { BACKUP_DIR } from './config.js';
import { CliError } from './errors.js';

// Snapshot the live login: the token plus the cached account profile (email/org)
// Claude Code shows in /status. Both must move together for a clean switch.
// oauth is null when not logged in.
function peekCurrent() {
  return { oauth: getCurrentOauth(), account: getAccountProfile() };
}

function captureCurrent() {
  const snapshot = peekCurrent();
  if (!snapshot.oauth) {
    throw new CliError('current credentials have no subscription login (you are not logged in)');
  }
  return snapshot;
}

export function add(name) {
  if (!name) throw new CliError('usage: claude-token add <name>');
  const snapshot = captureCurrent();
  const store = loadStore();
  const { created } = upsert(store, name, snapshot, Date.now());
  saveStore(store);
  const verb = created ? 'saved' : 'updated';
  const email = snapshot.account?.oauthAccount?.emailAddress;
  const who = email ? `, ${email}` : ', no account profile found';
  console.log(`${verb} '${name}' from current login (${subscriptionLabel(snapshot.oauth)}${who})`);
}

export function list() {
  const store = loadStore();
  if (store.tokens.length === 0) {
    console.log('no saved tokens. Add the current login with: claude-token add <name>');
    return;
  }
  const active = indexOfCurrent(store, peekCurrent());
  const nameWidth = Math.max(...store.tokens.map((t) => t.name.length), 4);
  const emailWidth = Math.max(...store.tokens.map((t) => accountLabel(t).length), 5);
  store.tokens.forEach((entry, index) => {
    console.log(entryRow(entry, { index, active: index === active, nameWidth, emailWidth }));
  });
  if (active === -1) {
    console.log('\nnote: the current login is not saved. Save it with: claude-token add <name>');
  }
}

export function swap(ref) {
  const store = loadStore();
  const target = resolveRef(store, ref);
  const live = peekCurrent();
  const outgoing = indexOfCurrent(store, live);

  if (outgoing === target.index) {
    // Same account: still sync the stored entry so tokens Claude Code rotated
    // while this account was active are not left stale.
    syncEntry(store, outgoing, live, Date.now());
    saveStore(store);
    console.log(`already on '${target.entry.name}' (stored token refreshed from live login)`);
    return;
  }

  backupCredentials(new Date().toISOString());

  // Capture the outgoing account's latest live token and profile before
  // overwriting, so anything Claude Code rotated while it was active is kept.
  if (outgoing !== -1) {
    syncEntry(store, outgoing, live, Date.now());
  } else if (live.oauth) {
    console.log(`note: current login was unsaved; a backup was kept in ${BACKUP_DIR}`);
  }

  applyOauth(target.entry.oauth);
  if (target.entry.account) {
    applyAccountProfile(target.entry.account);
  } else {
    console.log(`note: '${target.entry.name}' has no saved account profile; the email/org shown by`);
    console.log("      /status may be stale. Switch to it, run /login if needed, then re-add it.");
  }
  saveStore(store);

  const email = target.entry.account?.oauthAccount?.emailAddress;
  const who = email ? `, ${email}` : '';
  console.log(`switched to '${target.entry.name}' (${subscriptionLabel(target.entry.oauth)}${who})`);
  console.log('restart Claude Code for the change to take effect.');
}

export function current() {
  const live = peekCurrent();
  if (!live.oauth) {
    console.log('not logged in (no subscription login in credentials)');
    return;
  }
  const store = loadStore();
  const index = indexOfCurrent(store, live);
  if (index === -1) {
    console.log(`(unsaved)  ${subscriptionLabel(live.oauth)}  not saved as a token`);
    return;
  }
  console.log(describeEntry(store.tokens[index]));
}

export function remove(ref) {
  const store = loadStore();
  const target = resolveRef(store, ref);
  removeAt(store, target.index);
  saveStore(store);
  console.log(`removed '${target.entry.name}'`);
}

export function renameToken(ref, newName) {
  if (!ref || !newName) throw new CliError('usage: claude-token rename <name|index> <new-name>');
  const store = loadStore();
  const target = resolveRef(store, ref);
  const previous = rename(store, target.index, newName);
  saveStore(store);
  console.log(`renamed '${previous}' to '${newName}'`);
}
