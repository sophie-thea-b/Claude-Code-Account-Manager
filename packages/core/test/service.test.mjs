// Offline tests for the service's switch flow, run against a scratch HOME with
// the file backend forced, so the real Claude Code config is never touched.
// Covers the swap invariants: only the login fields move, the outgoing account's
// rotated tokens are re-synced into the store, and backups are kept and pruned.
// The env must be set before importing dist/, because config.js resolves every
// path from os.homedir() and the env at module load; hence the dynamic imports.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-token-service-'));
process.env.HOME = scratch;
process.env.USERPROFILE = scratch; // what os.homedir() reads on Windows
process.env.CLAUDE_TOKEN_BACKEND = 'file';
delete process.env.CLAUDE_CONFIG_DIR;

const { registerCurrent, swapTo, listEntries, currentLogin, startLogin, completeLogin } = await import(
  '../dist/service.js'
);
const { backupCredentials } = await import('../dist/credentials.js');
const { CREDENTIALS_PATH, ACCOUNT_CONFIG_PATH, STORE_PATH, BACKUP_DIR, MAX_BACKUPS } = await import(
  '../dist/config.js'
);
const { readJson, writeJson } = await import('../dist/json.js');
const { CliError } = await import('../dist/errors.js');

test.after(() => fs.rmSync(scratch, { recursive: true, force: true }));

function loginFor(tag, n = 0) {
  return {
    oauth: {
      accessToken: `access-${tag}-${n}`,
      refreshToken: `refresh-${tag}-${n}`,
      subscriptionType: 'max',
      expiresAt: 4_102_444_800_000,
      scopes: ['user:inference'],
    },
    profile: {
      oauthAccount: { accountUuid: `uuid-${tag}`, emailAddress: `${tag}@example.com` },
      userID: `user-${tag}`,
    },
  };
}

// Simulate a fresh `claude /login` as `tag`: live credentials + cached profile.
// Both files carry extra fields that a swap must leave untouched.
function logIn(tag) {
  const { oauth, profile } = loginFor(tag);
  fs.mkdirSync(path.dirname(CREDENTIALS_PATH), { recursive: true });
  writeJson(CREDENTIALS_PATH, { claudeAiOauth: oauth, mcpOAuth: { server: 'keep-me' } });
  writeJson(ACCOUNT_CONFIG_PATH, {
    oauthAccount: profile.oauthAccount,
    userID: profile.userID,
    projects: { '/some/project': { history: ['keep-me'] } },
  });
}

// Simulate Claude Code rotating the live tokens mid-session (profile unchanged).
function rotateLive(tag, n) {
  const creds = readJson(CREDENTIALS_PATH);
  creds.claudeAiOauth = {
    ...creds.claudeAiOauth,
    accessToken: `access-${tag}-${n}`,
    refreshToken: `refresh-${tag}-${n}`,
  };
  writeJson(CREDENTIALS_PATH, creds);
}

function reset() {
  fs.rmSync(path.join(scratch, '.claude'), { recursive: true, force: true });
  fs.rmSync(path.join(scratch, '.claude-token'), { recursive: true, force: true });
  fs.rmSync(ACCOUNT_CONFIG_PATH, { force: true });
}

test('registerCurrent snapshots the live login and marks it active', () => {
  reset();
  logIn('a');
  const added = registerCurrent('work');
  assert.equal(added.created, true);
  assert.equal(added.email, 'a@example.com');

  const list = listEntries();
  assert.equal(list.activeIndex, 0);
  assert.equal(list.entries[0].active, true);
  assert.equal(list.currentUnsaved, false);

  const stored = readJson(STORE_PATH).tokens[0];
  assert.equal(stored.oauth.accessToken, 'access-a-0');
  assert.equal(stored.account.oauthAccount.accountUuid, 'uuid-a');
});

test('registerCurrent reports an already-registered account instead of duplicating', () => {
  reset();
  logIn('a');
  registerCurrent('work');

  // Still on account 'a' (registered as 'work'): a second name must not duplicate.
  const dup = registerCurrent('duplicate');
  assert.equal(dup.alreadyRegistered, true);
  assert.equal(dup.created, false);
  assert.equal(dup.name, 'work');
  assert.equal(readJson(STORE_PATH).tokens.length, 1);

  // Re-registering under the same name re-snapshots the entry in place.
  rotateLive('a', 1);
  const again = registerCurrent('work');
  assert.equal(again.alreadyRegistered, false);
  assert.equal(again.created, false);
  const tokens = readJson(STORE_PATH).tokens;
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0].oauth.accessToken, 'access-a-1');
});

test('lastUsedAt is stamped on add and on swap for both sides', () => {
  reset();
  logIn('a');
  const before = Date.now();
  registerCurrent('work');
  const afterAdd = readJson(STORE_PATH).tokens[0].lastUsedAt;
  assert.ok(afterAdd >= before);
  assert.equal(listEntries().entries[0].lastUsedAt, afterAdd);

  logIn('b');
  registerCurrent('personal');
  const beforeSwap = Date.now();
  swapTo('work');
  const tokens = readJson(STORE_PATH).tokens;
  const work = tokens.find((t) => t.name === 'work');
  const personal = tokens.find((t) => t.name === 'personal');
  assert.ok(work.lastUsedAt >= beforeSwap);
  assert.ok(personal.lastUsedAt >= beforeSwap);
});

test('the active login is still recognized after Claude Code rotates its tokens', () => {
  reset();
  logIn('a');
  registerCurrent('work');
  rotateLive('a', 1);

  const current = currentLogin();
  assert.equal(current.saved, true);
  assert.equal(current.entry.name, 'work');
  assert.equal(listEntries().activeIndex, 0);
});

test('swap moves only the login fields and re-syncs the outgoing rotated token', () => {
  reset();
  logIn('a');
  registerCurrent('work');
  logIn('b');
  registerCurrent('personal');
  rotateLive('b', 1);

  const r = swapTo('work');
  assert.equal(r.alreadyActive, false);
  assert.equal(r.hadProfile, true);
  assert.equal(r.outgoingUnsaved, false);
  assert.equal(r.backupDir, BACKUP_DIR);

  // Live credentials now hold a's token; unrelated fields survive.
  const creds = readJson(CREDENTIALS_PATH);
  assert.equal(creds.claudeAiOauth.accessToken, 'access-a-0');
  assert.deepEqual(creds.mcpOAuth, { server: 'keep-me' });

  // The cached profile moved with the token; the rest of .claude.json survives.
  const cfg = readJson(ACCOUNT_CONFIG_PATH);
  assert.equal(cfg.oauthAccount.accountUuid, 'uuid-a');
  assert.equal(cfg.userID, 'user-a');
  assert.deepEqual(cfg.projects, { '/some/project': { history: ['keep-me'] } });

  // The token b rotated while active was captured into the store before the swap.
  const tokens = readJson(STORE_PATH).tokens;
  const personal = tokens.find((t) => t.name === 'personal');
  assert.equal(personal.oauth.accessToken, 'access-b-1');
  assert.equal(personal.oauth.refreshToken, 'refresh-b-1');

  // A backup of the pre-swap credentials was kept.
  const backups = fs.readdirSync(BACKUP_DIR).filter((f) => f.startsWith('credentials-'));
  assert.equal(backups.length, 1);
  const backup = readJson(path.join(BACKUP_DIR, backups[0]));
  assert.equal(backup.claudeAiOauth.accessToken, 'access-b-1');
});

test('swapping to the already-active entry syncs tokens without a backup', () => {
  reset();
  logIn('a');
  registerCurrent('work');
  rotateLive('a', 3);

  const r = swapTo('work');
  assert.equal(r.alreadyActive, true);
  assert.equal(r.backupDir, null);
  assert.equal(readJson(STORE_PATH).tokens[0].oauth.accessToken, 'access-a-3');
  assert.equal(fs.existsSync(BACKUP_DIR), false);
});

test('swapping away from an unsaved login flags it and keeps its backup', () => {
  reset();
  logIn('a');
  registerCurrent('work');
  logIn('c');

  const r = swapTo('work');
  assert.equal(r.outgoingUnsaved, true);
  assert.equal(readJson(CREDENTIALS_PATH).claudeAiOauth.accessToken, 'access-a-0');

  // c was never saved, so its only trace is the backup.
  const backups = fs.readdirSync(BACKUP_DIR).filter((f) => f.startsWith('credentials-'));
  assert.equal(backups.length, 1);
  const backup = readJson(path.join(BACKUP_DIR, backups[0]));
  assert.equal(backup.claudeAiOauth.accessToken, 'access-c-0');
});

test('swap accepts a numeric index and rejects bad refs with CliError', () => {
  reset();
  logIn('a');
  registerCurrent('work');
  logIn('b');
  registerCurrent('personal');

  assert.equal(swapTo('0').name, 'work');
  assert.throws(() => swapTo('9'), (e) => e instanceof CliError && /out of range/.test(e.message));
  assert.throws(() => swapTo('nope'), CliError);
  assert.throws(() => swapTo(undefined), CliError);
});

test('swap to a profileless entry leaves .claude.json untouched', () => {
  reset();
  fs.mkdirSync(path.dirname(CREDENTIALS_PATH), { recursive: true });
  writeJson(CREDENTIALS_PATH, { claudeAiOauth: loginFor('p').oauth });
  const added = registerCurrent('bare');
  assert.equal(added.email, null);

  logIn('a');
  registerCurrent('work');
  const r = swapTo('bare');
  assert.equal(r.hadProfile, false);
  assert.equal(readJson(CREDENTIALS_PATH).claudeAiOauth.accessToken, 'access-p-0');
  assert.equal(readJson(ACCOUNT_CONFIG_PATH).oauthAccount.accountUuid, 'uuid-a');
});

test('registerCurrent without a live login throws CliError', () => {
  reset();
  assert.throws(() => registerCurrent('work'), (e) => e instanceof CliError && /no credentials/.test(e.message));
});

// Mock the two network legs of the OAuth login: token exchange + profile.
function mockLoginFetch(tag, extras = {}) {
  globalThis.fetch = async (url) => {
    if (String(url).includes('/v1/oauth/token')) {
      return new Response(
        JSON.stringify({
          access_token: `access-${tag}-0`,
          refresh_token: `refresh-${tag}-0`,
          expires_in: 28800,
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        account: { uuid: `uuid-${tag}`, email: `${tag}@example.com`, ...extras },
      }),
      { status: 200 },
    );
  };
}

test('completeLogin saves a new account without touching the live login', async () => {
  reset();
  logIn('a');
  registerCurrent('work');

  const session = startLogin();
  mockLoginFetch('n', { has_claude_pro: true });
  const r = await completeLogin('newbie', `code#${session.state}`, session);
  assert.equal(r.created, true);
  assert.equal(r.alreadySavedAs, false);
  assert.equal(r.email, 'n@example.com');
  assert.equal(r.subscription, 'pro');

  const tokens = readJson(STORE_PATH).tokens;
  const saved = tokens.find((t) => t.name === 'newbie');
  assert.equal(saved.oauth.accessToken, 'access-n-0');
  assert.equal(saved.account.oauthAccount.accountUuid, 'uuid-n');
  assert.equal(saved.lastUsedAt, undefined);

  // The live login and active entry are untouched.
  assert.equal(readJson(CREDENTIALS_PATH).claudeAiOauth.accessToken, 'access-a-0');
  assert.equal(listEntries().entries.find((e) => e.active).name, 'work');
});

test('completeLogin updates an already-saved account instead of duplicating', async () => {
  reset();
  logIn('a');
  registerCurrent('work');

  const session = startLogin();
  mockLoginFetch('a');
  const r = await completeLogin('duplicate', `code#${session.state}`, session);
  assert.equal(r.alreadySavedAs, true);
  assert.equal(r.name, 'work');

  const tokens = readJson(STORE_PATH).tokens;
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0].oauth.accessToken, 'access-a-0');
  assert.equal(tokens[0].oauth.refreshToken, 'refresh-a-0');
});

test('credential backups are pruned to MAX_BACKUPS, oldest first', () => {
  reset();
  logIn('a');
  for (let i = 0; i < MAX_BACKUPS + 5; i++) {
    backupCredentials(`2026-01-01T00:00:${String(i).padStart(2, '0')}.000Z`);
  }
  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith('credentials-'))
    .sort();
  assert.equal(files.length, MAX_BACKUPS);
  assert.equal(files[0], 'credentials-2026-01-01T00-00-05-000Z.json');
});
