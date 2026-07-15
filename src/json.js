// Low-level JSON helpers. The only module that touches the filesystem for JSON.

import fs from 'node:fs';

export function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

// Write JSON with restrictive permissions since these files hold credentials.
export function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
}

export function exists(filePath) {
  return fs.existsSync(filePath);
}

export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}
