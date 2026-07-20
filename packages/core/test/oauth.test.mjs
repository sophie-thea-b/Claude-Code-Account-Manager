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

test('fetchProfile maps account identity, org fields, and subscription hints', async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        account: { uuid: 'uuid-1', email: 'a@example.com', display_name: 'Ada', has_claude_max: true },
        organization: {
          uuid: 'org-1',
          name: 'Acme',
          organization_type: 'claude_max',
          billing_type: 'stripe_subscription',
          rate_limit_tier: 'default_claude_max_5x',
        },
      }),
      { status: 200 },
    );
  const r = await fetchProfile('tok');
  assert.deepEqual(r.profile, {
    oauthAccount: {
      accountUuid: 'uuid-1',
      emailAddress: 'a@example.com',
      displayName: 'Ada',
      organizationUuid: 'org-1',
      organizationName: 'Acme',
      organizationType: 'claude_max',
      billingType: 'stripe_subscription',
    },
  });
  assert.equal(r.subscriptionType, 'max');
  assert.equal(r.rateLimitTier, 'default_claude_max_5x');
});

test('fetchProfile reads the team tier from organization_type', async () => {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        account: { uuid: 'uuid-2', email: 't@example.com', has_claude_max: false, has_claude_pro: false },
        organization: { organization_type: 'claude_team', rate_limit_tier: 'default_raven' },
      }),
      { status: 200 },
    );
  const r = await fetchProfile('tok');
  assert.equal(r.subscriptionType, 'team');
  assert.equal(r.rateLimitTier, 'default_raven');
  assert.equal(r.profile.oauthAccount.emailAddress, 't@example.com');
});

test('fetchProfile degrades to nulls on errors or unknown shapes', async () => {
  const empty = { profile: null, subscriptionType: null, rateLimitTier: null };

  globalThis.fetch = async () => new Response('nope', { status: 403 });
  assert.deepEqual(await fetchProfile('tok'), empty);

  globalThis.fetch = async () => {
    throw new Error('offline');
  };
  assert.deepEqual(await fetchProfile('tok'), empty);

  globalThis.fetch = async () => new Response(JSON.stringify({ unexpected: true }), { status: 200 });
  assert.deepEqual(await fetchProfile('tok'), empty);
});
