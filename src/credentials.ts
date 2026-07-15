// Gateway to Claude Code's live credentials. The only module that knows the
// blob's shape or the `claudeAiOauth` field. Everything else goes through here.
// Where the blob physically lives (file vs Keychain) is the backend's concern.

import fs from 'node:fs';
import path from 'node:path';
import { BACKUP_DIR, MAX_BACKUPS } from './config.js';
import { readCredentials, writeCredentials, credentialsLocation } from './backend.js';
import { writeJson, clone } from './json.js';
import { CliError } from './errors.js';
import type { CredentialsBlob, OAuthBlob } from './types.js';

function readBlob(): CredentialsBlob {
  const creds = readCredentials();
  if (creds === null) {
    throw new CliError(
      `no credentials found at ${credentialsLocation()}\n` +
        '  Log in with Claude Code first (run "claude" and use /login).',
    );
  }
  return creds;
}

// The active subscription OAuth blob, or null if not logged in.
export function getCurrentOauth(): OAuthBlob | null {
  return readBlob().claudeAiOauth || null;
}

// Replace only the subscription OAuth blob, leaving MCP auth and everything else intact.
export function applyOauth(oauth: OAuthBlob): void {
  const creds = readBlob();
  creds.claudeAiOauth = clone(oauth);
  writeCredentials(creds);
}

// Snapshot the credentials before mutating them; returns the backup path.
export function backupCredentials(timestamp: string): string {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = timestamp.replace(/[:.]/g, '-');
  const dest = path.join(BACKUP_DIR, `credentials-${stamp}.json`);
  writeJson(dest, readBlob());
  pruneBackups();
  return dest;
}

function pruneBackups(): void {
  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith('credentials-'))
    .sort();
  for (const f of files.slice(0, Math.max(0, files.length - MAX_BACKUPS))) {
    fs.rmSync(path.join(BACKUP_DIR, f), { force: true });
  }
}
