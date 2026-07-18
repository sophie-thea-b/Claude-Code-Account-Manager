// Offline tests for the OAuth login gateway: PKCE URL construction, the
// code#state exchange, and profile mapping. Runs against the compiled dist/
// with global fetch mocked, so there is no network access.

import test from 'node:test';
import assert from 'node:assert/strict';

import { beginLogin, exchangeCode, fetchProfile } from '../dist/oauth.js';
import { CliError } from '../dist/errors.js';

test('beginLogin builds a PKCE authorize URL without leaking the verifier', () => {
  const s = beginLogin();
  const url = new URL(s.url);
  assert.equal(url.origin + url.pathname, 'https://claude.ai/oauth/authorize');
  assert.equal(url.searchParams.get('code'), 'true');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('state'), s.state);
  assert.ok(url.searchParams.get('client_id'));
  assert.ok(url.searchParams.get('scope').includes('user:inference'));
  assert.ok(url.searchParams.get('code_challenge'));
  assert.ok(!s.url.includes(s.verifier));
  assert.notEqual(beginLogin().state, s.state);
});

test('exchangeCode posts the code half plus the PKCE verifier and maps tokens', async () => {
  const session = beginLogin();
  let captured;
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), body: new URLSearchParams(init.body) };
    return new Response(
      JSON.stringify({
        access_token: 'acc',
        refresh_token: 'ref',
        expires_in: 28800,
        scope: 'user:profile user:inference',
      }),
      { status: 200 },
    );
  };

  const before = Date.now();
  const oauth = await exchangeCode(`the-code#${session.state}`, session);
  assert.ok(captured.url.includes('/v1/oauth/token'));
  assert.equal(captured.body.get('grant_type'), 'authorization_code');
  assert.equal(captured.body.get('code'), 'the-code');
  assert.equal(captured.body.get('code_verifier'), session.verifier);
  assert.equal(captured.body.get('state'), session.state);
  assert.equal(oauth.accessToken, 'acc');
  assert.equal(oauth.refreshToken, 'ref');
  assert.ok(oauth.expiresAt >= before + 28800_000 - 5000);
  assert.deepEqual(oauth.scopes, ['user:profile', 'user:inference']);
});

test('exchangeCode rejects empty pastes and foreign-state codes', async () => {
  const session = beginLogin();
  await assert.rejects(() => exchangeCode('   ', session), CliError);
  await assert.rejects(
    () => exchangeCode('code#other-state', session),
    (e) => e instanceof CliError && /different sign-in/.test(e.message),
  );
});

test('exchangeCode maps an HTTP failure to a retryable CliError', async () => {
  const session = beginLogin();
  globalThis.fetch = async () => new Response('bad', { status: 400 });
  await assert.rejects(
    () => exchangeCode(`code#${session.state}`, session),
    (e) => e instanceof CliError && /400/.test(e.message),
  );
});

test('fetchProfile maps account identity and subscription hints', async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        account: { uuid: 'uuid-1', email_address: 'a@example.com', has_claude_max: true },
        organization: { organization_type: 'claude_max' },
      }),
      { status: 200 },
    );
  const r = await fetchProfile('tok');
  assert.deepEqual(r.profile, {
    oauthAccount: { accountUuid: 'uuid-1', emailAddress: 'a@example.com' },
  });
  assert.equal(r.subscriptionType, 'max');
});

test('fetchProfile degrades to nulls on errors or unknown shapes', async () => {
  globalThis.fetch = async () => new Response('nope', { status: 403 });
  assert.deepEqual(await fetchProfile('tok'), { profile: null, subscriptionType: null });

  globalThis.fetch = async () => {
    throw new Error('offline');
  };
  assert.deepEqual(await fetchProfile('tok'), { profile: null, subscriptionType: null });

  globalThis.fetch = async () => new Response(JSON.stringify({ unexpected: true }), { status: 200 });
  assert.deepEqual(await fetchProfile('tok'), { profile: null, subscriptionType: null });
});
