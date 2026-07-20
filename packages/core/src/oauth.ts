// Gateway to Claude's OAuth login endpoints (the flow behind /login). The only
// module that knows the authorize URL, the PKCE mechanics, or the code-exchange
// and profile response shapes. Pure network adapter: persistence stays in the
// service, and the live Claude Code credentials are never touched from here.

import { randomBytes, createHash } from 'node:crypto';
import {
  OAUTH_AUTHORIZE_URL,
  OAUTH_REDIRECT_URI,
  OAUTH_SCOPES,
  OAUTH_TOKEN_URL,
  OAUTH_CLIENT_ID,
  OAUTH_PROFILE_URL,
  OAUTH_BETA_HEADER,
  USAGE_USER_AGENT,
} from './config.js';
import { CliError } from './errors.js';
import type { OAuthBlob, AccountProfile, OAuthAccount } from './types.js';

// A pending browser login: the URL to open plus the PKCE secrets the code
// exchange must present. Held in memory by the front-end, never persisted.
export interface LoginSession {
  url: string;
  verifier: string;
  state: string;
}

function base64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function beginLogin(): LoginSession {
  const verifier = base64url(randomBytes(32));
  const state = base64url(randomBytes(32));
  const challenge = base64url(createHash('sha256').update(verifier).digest());
  const url = new URL(OAUTH_AUTHORIZE_URL);
  url.searchParams.set('code', 'true');
  url.searchParams.set('client_id', OAUTH_CLIENT_ID);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', OAUTH_REDIRECT_URI);
  url.searchParams.set('scope', OAUTH_SCOPES);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  return { url: url.toString(), verifier, state };
}

// Exchange the pasted approval code for tokens. The paste is shaped
// "<code>#<state>"; the state part guards against pasting a code from a
// different login attempt.
export async function exchangeCode(
  pasted: string,
  session: LoginSession,
): Promise<OAuthBlob & { accessToken: string; refreshToken: string }> {
  const [code, pastedState] = pasted.trim().split('#');
  if (!code) throw new CliError('no code pasted');
  if (pastedState && pastedState !== session.state) {
    throw new CliError('this code belongs to a different sign-in attempt; paste the newest one');
  }
  let res: Response;
  try {
    res = await fetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        state: session.state,
        redirect_uri: OAUTH_REDIRECT_URI,
        client_id: OAUTH_CLIENT_ID,
        code_verifier: session.verifier,
      }).toString(),
    });
  } catch (err) {
    throw new CliError(`network error during sign-in: ${(err as Error).message}`);
  }
  if (!res.ok) {
    throw new CliError(
      `sign-in failed (${res.status}); the code may be expired or already used - try again`,
    );
  }
  let body: Record<string, unknown>;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    throw new CliError('token endpoint returned invalid JSON');
  }
  if (typeof body.access_token !== 'string' || typeof body.refresh_token !== 'string') {
    throw new CliError('token endpoint response missing tokens');
  }
  const oauth: OAuthBlob & { accessToken: string; refreshToken: string } = {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
  };
  if (typeof body.expires_in === 'number') oauth.expiresAt = Date.now() + body.expires_in * 1000;
  if (typeof body.scope === 'string') oauth.scopes = body.scope.split(' ');
  return oauth;
}

export interface ProfileResult {
  profile: AccountProfile | null;
  subscriptionType: string | null;
  rateLimitTier: string | null;
}

// The token response carries no identity, so the subscription tier has to be
// inferred from the profile. Individual plans set the account flags; team and
// enterprise plans only spell it out in organization_type (e.g. "claude_team").
function detectSubscription(body: Record<string, unknown>): string | null {
  const acc = (body.account ?? {}) as Record<string, unknown>;
  if (acc.has_claude_max === true) return 'max';
  if (acc.has_claude_pro === true) return 'pro';
  const orgType = (body.organization as Record<string, unknown> | undefined)?.organization_type;
  if (typeof orgType === 'string') {
    for (const tier of ['max', 'pro', 'team', 'enterprise']) {
      if (orgType.includes(tier)) return tier;
    }
  }
  return null;
}

// The account identity behind an access token, for the cached profile /status
// reads. Best-effort: a login works without a profile (identity matching falls
// back to token equality), so any failure degrades to nulls instead of throwing.
export async function fetchProfile(accessToken: string): Promise<ProfileResult> {
  const empty = { profile: null, subscriptionType: null, rateLimitTier: null };
  try {
    const res = await fetch(OAUTH_PROFILE_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'anthropic-beta': OAUTH_BETA_HEADER,
        'User-Agent': USAGE_USER_AGENT,
      },
    });
    if (!res.ok) return empty;
    const body = (await res.json()) as Record<string, unknown>;
    const subscriptionType = detectSubscription(body);
    const org = (body.organization ?? {}) as Record<string, unknown>;
    const rateLimitTier =
      typeof org.rate_limit_tier === 'string' ? org.rate_limit_tier : null;
    const acc = (body.account ?? {}) as Record<string, unknown>;
    if (typeof acc.uuid !== 'string') return { profile: null, subscriptionType, rateLimitTier };
    const oauthAccount: OAuthAccount = { accountUuid: acc.uuid };
    if (typeof acc.email === 'string') oauthAccount.emailAddress = acc.email;
    if (typeof acc.display_name === 'string') oauthAccount.displayName = acc.display_name;
    if (typeof org.uuid === 'string') oauthAccount.organizationUuid = org.uuid;
    if (typeof org.name === 'string') oauthAccount.organizationName = org.name;
    if (typeof org.organization_type === 'string') oauthAccount.organizationType = org.organization_type;
    if (typeof org.billing_type === 'string') oauthAccount.billingType = org.billing_type;
    return { profile: { oauthAccount }, subscriptionType, rateLimitTier };
  } catch {
    return empty;
  }
}
