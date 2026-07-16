#!/usr/bin/env node
// Live probe: print 5-hour and weekly usage for every saved token, straight from
// the service. Uses your REAL ~/.claude-token store and hits the live
// (undocumented) usage endpoint.
//
//   pnpm build && node scripts/usage-probe.mjs [--refresh]
//
// Read-only by default. Pass --refresh to allow refreshing expired tokens, which
// ROTATES and rewrites them in the store (skipped for the active login, which
// uses Claude Code's live token).

import { usageForAll } from '../packages/core/dist/index.js';

const refresh = process.argv.includes('--refresh');
const results = await usageForAll({ refreshIfExpired: refresh });

if (results.length === 0) {
  console.log('no saved tokens (add one with: claude-token add <name>)');
  process.exit(0);
}

function bar(w) {
  if (!w) return 'n/a';
  const pct = Math.max(0, Math.min(100, Math.round(w.utilization)));
  const filled = Math.round(pct / 10);
  return `[${'#'.repeat(filled)}${'.'.repeat(10 - filled)}] ${pct}%  resets ${w.resetsAt}`;
}

for (const r of results) {
  const marker = r.active ? '*' : ' ';
  console.log(`${marker} ${r.name}  (${r.subscription ?? 'unknown'}, ${r.email ?? 'no profile'})`);
  if (r.unavailable) {
    console.log(`    usage unavailable: ${r.reason}`);
  } else {
    console.log(`    5h:        ${bar(r.report.fiveHour)}`);
    console.log(`    7d:        ${bar(r.report.sevenDay)}`);
    if (r.report.sevenDayOpus) console.log(`    7d opus:   ${bar(r.report.sevenDayOpus)}`);
    if (r.report.sevenDaySonnet) console.log(`    7d sonnet: ${bar(r.report.sevenDaySonnet)}`);
    console.log(`    (source: ${r.report.source}${r.refreshed ? ', token refreshed' : ''})`);
  }
}
