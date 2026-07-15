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
