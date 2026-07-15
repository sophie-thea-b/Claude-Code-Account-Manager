// Credential storage backend. The only module that knows where/how the live
// Claude Code credential blob is persisted on each platform: a plaintext
// .credentials.json file on Windows/Linux, the login Keychain on macOS.

import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { CREDENTIALS_PATH } from './config.js';
import { readJson, writeJson, exists } from './json.js';
import { CliError } from './errors.js';
import type { CredentialsBlob } from './types.js';

const KEYCHAIN_SERVICE = 'Claude Code-credentials';

interface Backend {
  read(): CredentialsBlob | null;
  write(data: CredentialsBlob): void;
  location(): string;
}

const fileBackend: Backend = {
  read() {
    if (!exists(CREDENTIALS_PATH)) return null;
    return readJson<CredentialsBlob>(CREDENTIALS_PATH);
  },
  write(data) {
    writeJson(CREDENTIALS_PATH, data);
  },
  location() {
    return CREDENTIALS_PATH;
  },
};

// Escape a value for the security(1) command-line parser: wrap in double
// quotes with backslash-escaped backslashes and quotes.
function securityQuote(value: string): string {
  return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

interface SecurityResult {
  ok: boolean;
  stdout?: string;
  status?: number;
  stderr?: string;
}

function runSecurity(args: string[], input?: string): SecurityResult {
  try {
    const stdout = execFileSync('security', args, {
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { ok: true, stdout };
  } catch (err) {
    const e = err as { status?: number; stderr?: Buffer | string; message?: string };
    return { ok: false, status: e.status, stderr: String(e.stderr || e.message) };
  }
}

// Some macOS setups (older Claude Code versions) use the credentials file
// instead of the Keychain; reads and writes must then both target the file.
function keychainItemExists(): boolean {
  return runSecurity(['find-generic-password', '-s', KEYCHAIN_SERVICE]).ok;
}

const keychainBackend: Backend = {
  read() {
    const res = runSecurity(['find-generic-password', '-s', KEYCHAIN_SERVICE, '-w']);
    if (!res.ok) {
      if (exists(CREDENTIALS_PATH)) return fileBackend.read();
      return null;
    }
    try {
      return JSON.parse((res.stdout ?? '').trim()) as CredentialsBlob;
    } catch {
      throw new CliError(`Keychain item "${KEYCHAIN_SERVICE}" does not contain valid JSON`);
    }
  },
  write(data) {
    if (!keychainItemExists() && exists(CREDENTIALS_PATH)) {
      fileBackend.write(data);
      return;
    }
    const json = JSON.stringify(data);
    // Feed the command via stdin (security -i) so the secret never appears in
    // the process list. -U updates the existing item in place.
    const account = os.userInfo().username;
    const command =
      'add-generic-password -U ' +
      `-s ${securityQuote(KEYCHAIN_SERVICE)} ` +
      `-a ${securityQuote(account)} ` +
      `-w ${securityQuote(json)}\n`;
    const res = runSecurity(['-i'], command);
    if (!res.ok) {
      throw new CliError(
        `failed to write Keychain item "${KEYCHAIN_SERVICE}": ${(res.stderr ?? '').trim()}`,
      );
    }
  },
  location() {
    if (!keychainItemExists() && exists(CREDENTIALS_PATH)) return fileBackend.location();
    return `macOS Keychain item "${KEYCHAIN_SERVICE}"`;
  },
};

// CLAUDE_TOKEN_BACKEND=file|keychain overrides platform detection (mainly for testing).
function selectBackend(): Backend {
  const forced = process.env.CLAUDE_TOKEN_BACKEND;
  if (forced === 'file') return fileBackend;
  if (forced === 'keychain') return keychainBackend;
  return process.platform === 'darwin' ? keychainBackend : fileBackend;
}

const backend = selectBackend();

// The parsed credential blob, or null if not present.
export function readCredentials(): CredentialsBlob | null {
  return backend.read();
}

export function writeCredentials(data: CredentialsBlob): void {
  backend.write(data);
}

// Human-readable description of where the live credentials are stored.
export function credentialsLocation(): string {
  return backend.location();
}
