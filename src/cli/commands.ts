// CLI command printers: call the application service and render its results with
// the presentation helpers in format.ts. All console output and user-facing
// wording lives here; orchestration lives in service.ts.

import * as service from '../core/service.js';
import { subscriptionLabel, accountLabel, describeEntry, entryRow, usageLine } from './format.js';

export function add(name: string | undefined): void {
  const r = service.addCurrent(name);
  const verb = r.created ? 'saved' : 'updated';
  const who = r.email ? `, ${r.email}` : ', no account profile found';
  console.log(`${verb} '${r.name}' from current login (${subscriptionLabel(r.subscription)}${who})`);
}

export function list(): void {
  const { entries, activeIndex } = service.listEntries();
  if (entries.length === 0) {
    console.log('no saved tokens. Add the current login with: claude-token add <name>');
    return;
  }
  const nameWidth = Math.max(...entries.map((e) => e.name.length), 4);
  const emailWidth = Math.max(...entries.map((e) => accountLabel(e.email).length), 5);
  for (const row of entries) {
    console.log(entryRow(row, { nameWidth, emailWidth }));
  }
  if (activeIndex === -1) {
    console.log('\nnote: the current login is not saved. Save it with: claude-token add <name>');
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
    console.log("      /status may be stale. Switch to it, run /login if needed, then re-add it.");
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
    console.log(`(unsaved)  ${subscriptionLabel(r.liveSubscription)}  not saved as a token`);
    return;
  }
  console.log(describeEntry(r.entry as NonNullable<typeof r.entry>));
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
    console.log('no saved tokens. Add the current login with: claude-token add <name>');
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
