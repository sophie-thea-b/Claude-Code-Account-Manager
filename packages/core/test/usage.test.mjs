// Offline tests for the usage gateway. Runs against this package's compiled dist/ output
// with global fetch mocked, so there is no network access. Run: pnpm test
// (which builds first) or `node --test` after a build.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  fetchUsage,
  probeUsageHeaders,
  refreshAccessToken,
  getUsage,
  UsageError,
  _resetUsageCaches,
} from '../dist/usage.js';

test('fetchUsage normalizes the usage-endpoint body', async () => {
  _resetUsageCaches();
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        five_hour: { utilization: 37, resets_at: '2026-02-08T04:59:59+00:00' },
        seven_day: { utilization: 26, resets_at: '2026-02-12T14:59:59+00:00' },
        seven_day_opus: null,
        seven_day_sonnet: { utilization: 1, resets_at: '2026-02-13T20:59:59+00:00' },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );

  const r = await fetchUsage('tok');
  assert.equal(r.source, 'usage-endpoint');
  assert.deepEqual(r.fiveHour, { utilization: 37, resetsAt: '2026-02-08T04:59:59+00:00' });
  assert.equal(r.sevenDayOpus, null);
  assert.equal(r.sevenDaySonnet.utilization, 1);
});

test('probeUsageHeaders reads unified headers (fraction -> percent)', async () => {
  globalThis.fetch = async () =>
    new Response('{}', {
      status: 200,
      headers: {
        'anthropic-ratelimit-unified-5h-utilization': '0.37',
        'anthropic-ratelimit-unified-5h-reset': '1800000000',
        'anthropic-ratelimit-unified-7d-utilization': '0.1',
        'anthropic-ratelimit-unified-7d-reset': '1800600000',
      },
    });

  const r = await probeUsageHeaders('tok');
  assert.equal(r.source, 'ratelimit-headers');
  assert.ok(Math.abs(r.fiveHour.utilization - 37) < 1e-9);
  assert.equal(r.fiveHour.resetsAt, new Date(1800000000 * 1000).toISOString());
});

test('refreshAccessToken parses rotated tokens and expires_in', async () => {
  const before = Date.now();
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ access_token: 'new-acc', refresh_token: 'new-ref', expires_in: 3600 }),
      { status: 200 },
    );

  const t = await refreshAccessToken('old-ref');
  assert.equal(t.accessToken, 'new-acc');
  assert.equal(t.refreshToken, 'new-ref');
  assert.ok(t.expiresAt >= before + 3600 * 1000 - 5000);
  assert.ok(t.expiresAt <= Date.now() + 3600 * 1000 + 5000);
});

test('getUsage caches within the TTL (single network call)', async () => {
  _resetUsageCaches();
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({ five_hour: { utilization: 5, resets_at: 'x' } }), {
      status: 200,
    });
  };

  await getUsage({ accessToken: 't', cacheKey: 'acc-1' });
  await getUsage({ accessToken: 't', cacheKey: 'acc-1' });
  assert.equal(calls, 1);
});

test('getUsage falls back to the header probe on 403', async () => {
  _resetUsageCaches();
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/oauth/usage')) return new Response('forbidden', { status: 403 });
    return new Response('{}', {
      status: 200,
      headers: {
        'anthropic-ratelimit-unified-5h-utilization': '0.5',
        'anthropic-ratelimit-unified-5h-reset': '1800000000',
      },
    });
  };

  const r = await getUsage({ accessToken: 't', cacheKey: 'acc-2' });
  assert.equal(r.source, 'ratelimit-headers');
  assert.equal(r.fiveHour.utilization, 50);
});

test('fetchUsage throws UsageError(unauthorized) on 401', async () => {
  globalThis.fetch = async () => new Response('nope', { status: 401 });
  await assert.rejects(
    () => fetchUsage('t'),
    (e) => e instanceof UsageError && e.code === 'unauthorized',
  );
});
