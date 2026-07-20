// Filesystem locations and tunables. The single place that knows where things live.

import path from 'node:path';
import os from 'node:os';

const HOME = os.homedir();

// Honour CLAUDE_CONFIG_DIR so this works with a custom Claude config location.
const RAW_CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR;
export const CLAUDE_CONFIG_DIR = RAW_CONFIG_DIR || path.join(HOME, '.claude');
export const CREDENTIALS_PATH = path.join(CLAUDE_CONFIG_DIR, '.credentials.json');

// The main config file holding the cached account profile (oauthAccount, userID).
// It lives beside the config dir at the home root by default, or inside a custom
// CLAUDE_CONFIG_DIR when one is set.
export const ACCOUNT_CONFIG_PATH = RAW_CONFIG_DIR
  ? path.join(RAW_CONFIG_DIR, '.claude.json')
  : path.join(HOME, '.claude.json');

export const STORE_DIR = path.join(HOME, '.claude-token');
export const STORE_PATH = path.join(STORE_DIR, 'tokens.json');
export const BACKUP_DIR = path.join(STORE_DIR, 'backups');

// How many credential backups to retain before pruning the oldest.
export const MAX_BACKUPS = 20;

// Subscription-usage / OAuth API (undocumented endpoints Claude Code uses).
// Community-discovered and unofficial; they may change or throttle. All network
// access is isolated in usage.ts, so this is the only place these live.
export const OAUTH_USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
export const MESSAGES_URL = 'https://api.anthropic.com/v1/messages';
export const OAUTH_TOKEN_URL = 'https://platform.claude.com/v1/oauth/token';
export const OAUTH_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e';

// Browser login flow (the same flow Claude Code's /login runs). code=true on the
// authorize URL selects the paste-a-code variant instead of a localhost callback.
export const OAUTH_AUTHORIZE_URL = 'https://claude.ai/oauth/authorize';
export const OAUTH_REDIRECT_URI = 'https://platform.claude.com/oauth/code/callback';
export const OAUTH_SCOPES =
  'user:profile user:inference user:sessions:claude_code user:mcp_servers user:file_upload';
export const OAUTH_PROFILE_URL = 'https://api.anthropic.com/api/oauth/profile';
export const OAUTH_BETA_HEADER = 'oauth-2025-04-20';
export const ANTHROPIC_VERSION = '2023-06-01';

// Sent as User-Agent; a non-claude-code UA triggers aggressive 429s. Overridable
// so it can be kept current if Anthropic starts checking the version.
export const USAGE_USER_AGENT = process.env.CLAUDE_TOKEN_USER_AGENT || 'claude-code/1.0.0';

// Cheap model for the header-probe fallback (~1 output token per poll).
export const PROBE_MODEL = 'claude-haiku-4-5-20251001';

// Minimum time between live usage fetches per account (the endpoint is throttled).
export const USAGE_CACHE_TTL_MS = 180_000;
