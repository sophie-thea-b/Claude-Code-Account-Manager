#!/usr/bin/env node
// Consolidate the per-package changelogs Changesets writes into one root
// CHANGELOG.md. The three packages share a single lockstep version, so their
// changelogs are redundant: this merges each version's entries (union of unique
// bullets, dropping internal dependency-bump noise) and deletes the per-package
// files. Runs after `changeset version` via `pnpm version:packages`.
//
//   node scripts/consolidate-changelog.mjs
//
// Idempotent: the root changelog is the durable history, so re-running merges
// against it without duplicating versions or losing older entries.

import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT_CHANGELOG = join(root, 'CHANGELOG.md');
const PACKAGE_CHANGELOGS = ['core', 'cli', 'gui'].map((p) =>
  join(root, 'packages', p, 'CHANGELOG.md'),
);

const TITLE = '# Changelog';
const HEADING_ORDER = ['Major Changes', 'Minor Changes', 'Patch Changes'];

// Parse a Changesets changelog into version -> heading -> bullets[]. A bullet is
// one top-level "- " item plus any indented continuation lines beneath it.
function parse(text) {
  const versions = new Map();
  let version = null;
  let heading = null;
  let bullet = null;

  const flush = () => {
    if (version && heading && bullet) {
      const sections = versions.get(version);
      const bullets = sections.get(heading) ?? [];
      bullets.push(bullet.join('\n').trimEnd());
      sections.set(heading, bullets);
    }
    bullet = null;
  };

  for (const line of text.split('\n')) {
    const versionMatch = /^## (.+)$/.exec(line);
    if (versionMatch) {
      flush();
      version = versionMatch[1].trim();
      heading = null;
      if (!versions.has(version)) versions.set(version, new Map());
      continue;
    }
    const headingMatch = /^### (.+)$/.exec(line);
    if (headingMatch) {
      flush();
      heading = headingMatch[1].trim();
      continue;
    }
    if (/^- /.test(line)) {
      flush();
      bullet = [line];
      continue;
    }
    if (bullet) bullet.push(line);
  }
  flush();
  return versions;
}

// Dependency-bump entries that only exist because packages depend on each other.
function isBoilerplate(bullet) {
  return /^- Updated dependencies\b/.test(bullet);
}

// Merge several parsed changelogs, unioning bullets per version + heading.
function merge(maps) {
  const out = new Map();
  for (const map of maps) {
    for (const [version, sections] of map) {
      if (!out.has(version)) out.set(version, new Map());
      const target = out.get(version);
      for (const [heading, bullets] of sections) {
        const merged = target.get(heading) ?? [];
        const seen = new Set(merged.map((b) => b.trim()));
        for (const bullet of bullets) {
          const key = bullet.trim();
          if (!key || isBoilerplate(bullet) || seen.has(key)) continue;
          seen.add(key);
          merged.push(bullet);
        }
        if (merged.length) target.set(heading, merged);
      }
    }
  }
  return out;
}

function compareVersionsDesc(a, b) {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pb[i] || 0) - (pa[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

function headingRank(heading) {
  const index = HEADING_ORDER.indexOf(heading);
  return index === -1 ? HEADING_ORDER.length : index;
}

function render(merged) {
  const parts = [TITLE, ''];
  for (const version of [...merged.keys()].sort(compareVersionsDesc)) {
    parts.push(`## ${version}`, '');
    const sections = merged.get(version);
    const headings = [...sections.keys()].sort((a, b) => headingRank(a) - headingRank(b));
    for (const heading of headings) {
      const bullets = sections.get(heading);
      if (!bullets.length) continue;
      parts.push(`### ${heading}`, '');
      for (const bullet of bullets) parts.push(bullet, '');
    }
  }
  return parts.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

const maps = [];
if (existsSync(ROOT_CHANGELOG)) maps.push(parse(readFileSync(ROOT_CHANGELOG, 'utf8')));
for (const file of PACKAGE_CHANGELOGS) {
  if (existsSync(file)) maps.push(parse(readFileSync(file, 'utf8')));
}

if (maps.length === 0) {
  console.log('consolidate-changelog: no changelogs found, nothing to do');
  process.exit(0);
}

const merged = merge(maps);
writeFileSync(ROOT_CHANGELOG, render(merged));

let removed = 0;
for (const file of PACKAGE_CHANGELOGS) {
  if (existsSync(file)) {
    rmSync(file);
    removed++;
  }
}

console.log(
  `consolidate-changelog: wrote CHANGELOG.md (${merged.size} version${
    merged.size === 1 ? '' : 's'
  }), removed ${removed} per-package changelog${removed === 1 ? '' : 's'}`,
);
