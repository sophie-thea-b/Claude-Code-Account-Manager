// Offline tests for the pure display helpers used by the menu and `usage`.
// Runs against compiled dist/. Run: pnpm test (builds first) or `node --test`.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  bar,
  countdown,
  matchesQuery,
  usageLine,
  savedStatus,
  lastUsedStatus,
} from '../dist/format.js';

test('bar renders proportional fill', () => {
  assert.equal(bar(0, 10), '░░░░░░░░░░');
  assert.equal(bar(100, 10), '██████████');
  assert.equal(bar(50, 10), '█████░░░░░');
  assert.equal(bar(150, 10), '██████████'); // clamps high
  assert.equal(bar(-5, 10), '░░░░░░░░░░'); // clamps low
});

test('countdown formats time remaining', () => {
  const now = Date.parse('2026-02-08T00:00:00Z');
  const inHM = new Date(now + (2 * 3600 + 14 * 60) * 1000).toISOString();
  const inDays = new Date(now + (3 * 86400 + 4 * 3600) * 1000).toISOString();
  const inMins = new Date(now + 45 * 60 * 1000).toISOString();
  const soon = new Date(now + 30 * 1000).toISOString();

  assert.equal(countdown(inHM, now), '2h 14m');
  assert.equal(countdown(inDays, now), '3d 4h');
  assert.equal(countdown(inMins, now), '45m');
  assert.equal(countdown(soon, now), '<1m');
  assert.equal(countdown(new Date(now - 1000).toISOString(), now), 'now');
  assert.equal(countdown('not-a-date', now), '?');
});

test('matchesQuery is case-insensitive substring', () => {
  assert.equal(matchesQuery('WorkAccount', 'work'), true);
  assert.equal(matchesQuery('WorkAccount', 'ACC'), true);
  assert.equal(matchesQuery('WorkAccount', 'personal'), false);
  assert.equal(matchesQuery('anything', ''), true);
  assert.equal(matchesQuery('anything', '  '), true);
});

test('savedStatus and lastUsedStatus render relative ages with fallbacks', () => {
  const now = Date.now();
  assert.equal(savedStatus(null), 'saved time unknown');
  assert.equal(savedStatus(now), 'saved just now');
  assert.match(savedStatus(now - 5 * 60000), /^saved 5m ago$/);
  assert.equal(lastUsedStatus(null), 'never used');
  assert.match(lastUsedStatus(now - 3 * 3600000), /^used 3h ago$/);
  assert.match(lastUsedStatus(now - 3 * 86400000), /^used 3d ago$/);
});

test('usageLine renders a window or not-started', () => {
  const now = Date.parse('2026-02-08T00:00:00Z');
  const w = { utilization: 62, resetsAt: new Date(now + 2 * 3600 * 1000).toISOString() };
  assert.equal(usageLine(w, now), '██████░░░░  62%  resets in 2h 0m');
  assert.equal(usageLine(null, now), '░░░░░░░░░░   0%  not started');
});
