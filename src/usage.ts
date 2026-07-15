// Gateway to Claude Code's (undocumented) subscription-usage endpoints. The only
// module that knows these URLs, headers, and response shapes. The endpoints are
// unofficial and throttled, so everything about them is isolated here — the rest
// of the app depends only on the normalized UsageReport.
//
// This is a pure network adapter: it fetches/refreshes and normalizes. It does
// NOT read or write the token store; the service persists rotated tokens.

import {
  OAUTH_USAGE_URL,
  MESSAGES_URL,
  OAUTH_TOKEN_URL,
  OAUTH_CLIENT_ID,
  OAUTH_BETA_HEADER,
  ANTHROPIC_VERSION,
  USAGE_USER_AGENT,
  PROBE_MODEL,
  USAGE_CACHE_TTL_MS,
} from './config.js';
import type { UsageReport, UsageWindow, RefreshedTokens } from './types.js';

export type UsageErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'rate-limited'
  | 'network'
  | 'bad-response';

export class UsageError extends Error {
  code: UsageErrorCode;
  status?: number;
  constructor(code: UsageErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'UsageError';
    this.code = code;
    this.status = status;
  }
}

// The usage endpoint reports utilization as 0–100 percent already.
function toWindow(raw: unknown): UsageWindow | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as { utilization?: unknown; resets_at?: unknown };
  if (typeof o.utilization !== 'number' || typeof o.resets_at !== 'string') return null;
  return { utilization: o.utilization, resetsAt: o.resets_at };
}

function normalizeUsageBody(body: unknown, fetchedAt: number): UsageReport {
  const b = (body ?? {}) as Record<string, unknown>;
  return {
    fiveHour: toWindow(b.five_hour),
    sevenDay: toWindow(b.seven_day),
    sevenDayOpus: toWindow(b.seven_day_opus),
    sevenDaySonnet: toWindow(b.seven_day_sonnet),
    source: 'usage-endpoint',
    fetchedAt,
  };
}

// Rate-limit headers report utilization as a 0–1 fraction; scale to percent.
function headerWindow(headers: Headers, prefix: string): UsageWindow | null {
  const util = headers.get(`anthropic-ratelimit-unified-${prefix}-utilization`);
  const reset = headers.get(`anthropic-ratelimit-unified-${prefix}-reset`);
  if (util === null || reset === null) return null;
  const fraction = Number(util);
  const resetSec = Number(reset);
  if (!Number.isFinite(fraction) || !Number.isFinite(resetSec)) return null;
  return { utilization: fraction * 100, resetsAt: new Date(resetSec * 1000).toISOString() };
}

function authHeaders(accessToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    'anthropic-beta': OAUTH_BETA_HEADER,
    'User-Agent': USAGE_USER_AGENT,
  };
}

function classify(status: number): UsageErrorCode {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 429) return 'rate-limited';
  return 'bad-response';
}

async function doFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    throw new UsageError('network', `network error: ${(err as Error).message}`);
  }
}

// Primary source: GET /api/oauth/usage. Requires the user:profile scope.
export async function fetchUsage(accessToken: string): Promise<UsageReport> {
  const res = await doFetch(OAUTH_USAGE_URL, {
    method: 'GET',
    headers: { ...authHeaders(accessToken), 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    throw new UsageError(classify(res.status), `usage endpoint returned ${res.status}`, res.status);
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new UsageError('bad-response', 'usage endpoint returned invalid JSON');
  }
  return normalizeUsageBody(body, Date.now());
}

// Fallback source: a 1-token POST /v1/messages, read from the unified rate-limit
// headers. Works with only the user:inference scope. Costs ~1 output token.
export async function probeUsageHeaders(accessToken: string): Promise<UsageReport> {
  const res = await doFetch(MESSAGES_URL, {
    method: 'POST',
    headers: {
      ...authHeaders(accessToken),
      'anthropic-version': ANTHROPIC_VERSION,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: PROBE_MODEL,
      max_tokens: 1,
      messages: [{ role: 'user', content: '.' }],
    }),
  });
  // The headers ride on success AND on a 429; only auth failures are fatal here.
  if (res.status === 401 || res.status === 403) {
    throw new UsageError(classify(res.status), `messages probe returned ${res.status}`, res.status);
  }
  const fiveHour = headerWindow(res.headers, '5h');
  const sevenDay = headerWindow(res.headers, '7d');
  if (!fiveHour && !sevenDay) {
    throw new UsageError('bad-response', 'no rate-limit headers on messages response', res.status);
  }
  return {
    fiveHour,
    sevenDay,
    sevenDayOpus: null,
    sevenDaySonnet: null,
    source: 'ratelimit-headers',
    fetchedAt: Date.now(),
  };
}

// Refresh a (rotating) refresh token. The caller MUST persist the returned tokens,
// because the old refresh token is invalid after this call.
export async function refreshAccessToken(refreshToken: string): Promise<RefreshedTokens> {
  const res = await doFetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: OAUTH_CLIENT_ID,
    }).toString(),
  });
  if (!res.ok) {
    throw new UsageError(classify(res.status), `token refresh returned ${res.status}`, res.status);
  }
  let body: Record<string, unknown>;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    throw new UsageError('bad-response', 'token endpoint returned invalid JSON');
  }
  const accessToken = body.access_token;
  if (typeof accessToken !== 'string') {
    throw new UsageError('bad-response', 'token endpoint response missing access_token');
  }
  const rotated = typeof body.refresh_token === 'string' ? body.refresh_token : refreshToken;
  let expiresAt: number | null = null;
  if (typeof body.expires_in === 'number') expiresAt = Date.now() + body.expires_in * 1000;
  else if (typeof body.expires_at === 'number') expiresAt = body.expires_at;
  return { accessToken, refreshToken: rotated, expiresAt };
}

const cache = new Map<string, UsageReport>();
const cooldownUntil = new Map<string, number>();

export interface GetUsageOptions {
  accessToken: string;
  cacheKey: string; // stable per account (e.g. accountUuid) so rotation doesn't bust it
  force?: boolean;
}

// Fetch usage for one account with per-account caching, a 429 cooldown, and an
// automatic header-probe fallback when the usage endpoint is forbidden.
export async function getUsage(opts: GetUsageOptions): Promise<UsageReport> {
  const { accessToken, cacheKey, force } = opts;
  const now = Date.now();

  const cached = cache.get(cacheKey);
  if (!force && cached && now - cached.fetchedAt < USAGE_CACHE_TTL_MS) {
    return cached;
  }

  if (!force && now < (cooldownUntil.get(cacheKey) ?? 0)) {
    if (cached) return cached;
    throw new UsageError('rate-limited', 'cooling down after a rate limit');
  }

  try {
    const report = await fetchUsage(accessToken);
    cache.set(cacheKey, report);
    return report;
  } catch (err) {
    const e = err as UsageError;
    if (e.code === 'rate-limited') {
      cooldownUntil.set(cacheKey, Date.now() + USAGE_CACHE_TTL_MS);
      if (cached) return cached;
      throw e;
    }
    if (e.code === 'forbidden') {
      // Token lacks user:profile → fall back to the rate-limit-header probe.
      const report = await probeUsageHeaders(accessToken);
      cache.set(cacheKey, report);
      return report;
    }
    throw e;
  }
}

// Test hook: clear module-level caches between cases.
export function _resetUsageCaches(): void {
  cache.clear();
  cooldownUntil.clear();
}
