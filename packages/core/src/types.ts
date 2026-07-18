// Shared shapes for the on-disk files this tool reads/writes, plus the
// display-safe rows the service hands to front-ends. Only fields the code touches
// are declared; other fields present on disk (mcpAuth, projects, history, …) are
// preserved at runtime because gateways mutate the parsed object rather than
// rebuilding it.

// The subscription OAuth blob stored under `claudeAiOauth`.
export interface OAuthBlob {
  accessToken?: string;
  refreshToken?: string;
  subscriptionType?: string;
  expiresAt?: number;
  scopes?: string[];
}

// The cached account identity that drives the email/org shown by /status.
export interface OAuthAccount {
  accountUuid?: string;
  emailAddress?: string;
}

export interface AccountProfile {
  oauthAccount: OAuthAccount;
  userID?: string;
}

// Claude Code's live credentials file / Keychain blob.
export interface CredentialsBlob {
  claudeAiOauth?: OAuthBlob;
}

// Claude Code's main config file (.claude.json), the parts this tool edits.
export interface AccountConfigFile {
  oauthAccount?: OAuthAccount;
  userID?: string;
}

// A saved token in this tool's own store. lastUsedAt is the last moment the
// entry was the active login as observed by this tool; absent if never active.
export interface StoreEntry {
  name: string;
  oauth: OAuthBlob;
  account: AccountProfile | null;
  savedAt: number;
  lastUsedAt?: number;
}

export interface Store {
  tokens: StoreEntry[];
}

// A snapshot of the live login: token + cached profile (either may be absent).
export interface LiveSnapshot {
  oauth: OAuthBlob | null;
  account: AccountProfile | null;
}

// A live snapshot known to be logged in (oauth present).
export interface CapturedSnapshot {
  oauth: OAuthBlob;
  account: AccountProfile | null;
}

// A display-safe view of a token (no secrets) for CLI/GUI rendering.
export interface EntryRow {
  name: string;
  index: number;
  active: boolean;
  subscription: string | null;
  email: string | null;
  savedAt: number | null;
  lastUsedAt: number | null;
}

// One usage window (5-hour or weekly). utilization is normalized to 0–100 percent.
export interface UsageWindow {
  utilization: number;
  resetsAt: string; // ISO-8601
}

// Normalized usage for one account, from either the usage endpoint or the
// rate-limit-header fallback.
export interface UsageReport {
  fiveHour: UsageWindow | null;
  sevenDay: UsageWindow | null;
  sevenDayOpus: UsageWindow | null;
  sevenDaySonnet: UsageWindow | null;
  source: 'usage-endpoint' | 'ratelimit-headers';
  fetchedAt: number;
}

// Result of a token refresh. Refresh tokens rotate, so the caller MUST persist these.
export interface RefreshedTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number | null;
}
