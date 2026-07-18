// Dev launcher: starts the Vite dev server, then Electron pointed at it via
// VITE_DEV_SERVER_URL, so renderer edits hot-reload in the open window.
// Main-process/preload edits still need a relaunch; core edits a core rebuild.

import { spawn } from 'node:child_process';
import { createServer } from 'vite';

const server = await createServer();
await server.listen();
server.printUrls();
const url = server.resolvedUrls.local[0];

const { default: electronPath } = await import('electron');
const electron = spawn(electronPath, ['.'], {
  stdio: ['inherit', 'inherit', 'pipe'],
  env: { ...process.env, VITE_DEV_SERVER_URL: url },
});

// DevTools always requests Chrome's Autofill protocol domain, which Electron
// does not implement; Chromium logs that as a console error. Drop those lines.
const NOISE = /Request Autofill\.\w+ failed/;
let pending = '';
electron.stderr.on('data', (chunk) => {
  pending += chunk;
  const lines = pending.split('\n');
  pending = lines.pop();
  for (const line of lines) {
    if (!NOISE.test(line)) process.stderr.write(line + '\n');
  }
});
electron.stderr.on('end', () => {
  if (pending && !NOISE.test(pending)) process.stderr.write(pending);
});

electron.on('close', async () => {
  await server.close();
  process.exit(0);
});
