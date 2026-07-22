// CLI command printers: call the application service and render its results with
// the presentation helpers in format.ts. All console output and user-facing
// wording lives here; orchestration lives in service.ts.

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import * as service from '@claude-token/core';
import { CliError } from '@claude-token/core';
import {
  subscriptionLabel,
  accountLabel,
  describeEntry,
  entryRow,
  usageLine,
  savedStatus,
} from './format.js';

export function register(name: string | undefined): void {
  const r = service.registerCurrent(name);
  if (r.alreadyRegistered) {
    console.log(`this login is already registered as '${r.name}'`);
    return;
  }
  const verb = r.created ? 'registered' : 'updated';
  const who = r.email ? `, ${r.email}` : ', no account profile found';
  console.log(`${verb} '${r.name}' from the current login (${subscriptionLabel(r.subscription)}${who})`);
}

export function list(): void {
  const { entries, activeIndex } = service.listEntries();
  if (entries.length === 0) {
    console.log('no saved tokens. Register the current login with: claude-token register <name>');
    return;
  }
  const nameWidth = Math.max(...entries.map((e) => e.name.length), 4);
  const emailWidth = Math.max(...entries.map((e) => accountLabel(e.email).length), 5);
  const savedWidth = Math.max(...entries.map((e) => savedStatus(e.savedAt).length));
  for (const row of entries) {
    console.log(entryRow(row, { nameWidth, emailWidth, savedWidth }));
  }
  if (activeIndex === -1) {
    console.log('\nnote: the current login is not registered. Register it with: claude-token register <name>');
  }
}

export function swap(ref: string | undefined): void {
  const r = service.swapTo(ref);
  if (r.alreadyActive) {
    console.log(`already on '${r.name}' (stored token refreshed from live login)`);
    return;
  }
  if (r.outgoingUnsaved) {
    console.log(`note: current login was unsaved; a backup was kept in ${r.backupDir}`);
  }
  if (!r.hadProfile) {
    console.log(`note: '${r.name}' has no saved account profile; the email/org shown by`);
    console.log("      /status may be stale. Switch to it, run /login if needed, then register it.");
  }
  const who = r.email ? `, ${r.email}` : '';
  console.log(`switched to '${r.name}' (${subscriptionLabel(r.subscription)}${who})`);
  console.log('restart Claude Code for the change to take effect.');
}

export function current(): void {
  const r = service.currentLogin();
  if (!r.loggedIn) {
    console.log('not logged in (no subscription login in credentials)');
    return;
  }
  if (!r.saved) {
    console.log(`current login: ${subscriptionLabel(r.liveSubscription)} (not registered)`);
    console.log('register it with: claude-token register <name>');
    return;
  }
  console.log(describeEntry(r.entry as NonNullable<typeof r.entry>));
}

// Best-effort default-browser launch; the printed URL is the fallback.
function openBrowser(url: string): void {
  try {
    const [cmd, args] =
      process.platform === 'darwin'
        ? ['open', [url]]
        : process.platform === 'win32'
          ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
          : ['xdg-open', [url]];
    spawn(cmd, args as string[], { detached: true, stdio: 'ignore' }).unref();
  } catch {
    // Ignore; the user can open the printed URL manually.
  }
}

async function promptLine(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

// Browser sign-in to another account, saved under a name. Never touches the
// current live login, so nothing needs syncing or restarting.
export async function newLogin(name: string | undefined): Promise<void> {
  if (!name) throw new CliError('usage: claude-token new <name>');
  const session = service.startLogin();
  console.log('opening the sign-in page in your browser...');
  console.log(`if nothing opens, use this URL:\n  ${session.url}\n`);
  openBrowser(session.url);
  const pasted = await promptLine('after approving, paste the code shown here: ');
  const r = await service.completeLogin(name, pasted, session);
  if (r.alreadySavedAs) {
    console.log(`this account is already saved as '${r.name}'; updated it with fresh tokens`);
    return;
  }
  const who = r.email ? `, ${r.email}` : '';
  console.log(`${r.created ? 'saved' : 'updated'} '${r.name}' (${subscriptionLabel(r.subscription)}${who})`);
  console.log(`switch to it with: claude-token ${r.name}`);
}

export function remove(ref: string | undefined): void {
  const r = service.removeEntry(ref);
  console.log(`removed '${r.name}'`);
}

export function renameToken(ref: string | undefined, newName: string | undefined): void {
  const r = service.renameEntry(ref, newName);
  console.log(`renamed '${r.previous}' to '${r.newName}'`);
}

// Non-interactive usage overview: 5h + weekly limits for every saved token.
export async function usage(): Promise<void> {
  const results = await service.usageForAll({ refreshIfExpired: true });
  if (results.length === 0) {
    console.log('no saved tokens. Register the current login with: claude-token register <name>');
    return;
  }
  const now = Date.now();
  for (const r of results) {
    const marker = r.active ? '*' : ' ';
    console.log(`${marker} ${r.name}  (${subscriptionLabel(r.subscription)}, ${accountLabel(r.email)})`);
    if (r.unavailable) {
      console.log(`    usage unavailable: ${r.reason}`);
    } else if (r.report) {
      console.log(`    5h:     ${usageLine(r.report.fiveHour, now)}`);
      console.log(`    weekly: ${usageLine(r.report.sevenDay, now)}`);
    }
  }
}
