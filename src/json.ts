// Low-level JSON helpers. The only module that touches the filesystem for JSON.

import fs from 'node:fs';

export function readJson<T = unknown>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

// Write JSON with restrictive permissions since these files hold credentials.
export function writeJson(filePath: string, data: unknown): void {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
}

export function exists(filePath: string): boolean {
  return fs.existsSync(filePath);
}

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
