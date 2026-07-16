// Gateway to Claude Code's main config (.claude.json), specifically the cached
// account profile that drives the email/org shown by /status. The only module
// that knows this file holds `oauthAccount` and `userID`.

import { ACCOUNT_CONFIG_PATH } from './config.js';
import { readJson, writeJson, exists, clone } from './json.js';
import { CliError } from './errors.js';
import type { AccountProfile, AccountConfigFile } from './types.js';

// The account profile { oauthAccount, userID }, or null if not present.
export function getAccountProfile(): AccountProfile | null {
  if (!exists(ACCOUNT_CONFIG_PATH)) return null;
  const cfg = readJson<AccountConfigFile>(ACCOUNT_CONFIG_PATH);
  if (!cfg.oauthAccount) return null;
  return { oauthAccount: clone(cfg.oauthAccount), userID: cfg.userID };
}

// Replace only the account-identity fields, leaving the rest of the config
// (projects, history, settings) untouched.
export function applyAccountProfile(profile: AccountProfile): void {
  if (!exists(ACCOUNT_CONFIG_PATH)) {
    throw new CliError(`no config file at ${ACCOUNT_CONFIG_PATH}`);
  }
  const cfg = readJson<AccountConfigFile>(ACCOUNT_CONFIG_PATH);
  cfg.oauthAccount = clone(profile.oauthAccount);
  if (profile.userID !== undefined) cfg.userID = profile.userID;
  writeJson(ACCOUNT_CONFIG_PATH, cfg);
}
