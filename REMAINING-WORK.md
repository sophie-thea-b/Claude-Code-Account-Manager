# Remaining Work

Replaces the original 6-phase implementation plan, which is now mostly historical: the service
layer, usage gateway, Electron skeleton, and dashboard are all built and committed. Only the
open items are listed here.

**Done:** shared core + service layer · usage gateway (`/api/oauth/usage` + header-probe fallback
+ refresh + per-account cache) · rich Ink CLI · Electron skeleton over IPC · React dashboard ·
pnpm workspace (`packages/core` + `packages/cli` + `packages/gui`) · local ad-hoc-signed `.app`.

---

## 1. Dashboard polish & verification

- [ ] **UI polish.** Current verdict: "fine for a first version but not great". Needs specifics
      (density/spacing, bars, typography, header) before changing anything.
- [ ] **Verify against real data** — numbers in the cards match `node scripts/usage-probe.mjs`.
- [ ] **Verify the switch flow** — clicking Switch flips the active card, writes a backup to
      `~/.claude-token/backups/`, and shows the "restart Claude Code" guidance.
- [ ] **Verify graceful degradation** — with the network down, cards show `unavailable` rather
      than crashing or hanging.

## 2. CLI installability *(new — not in the original plan)*

`packages/cli` depends on `@claude-token/core` via `workspace:*`, so it is **not installable as-is**
from a tarball or npm: the dependency would not resolve. Pick one:

- [ ] **Bundle core into the CLI at build** (esbuild, marking `ink`/`react` external) → one
      self-contained artifact, installable via npm *or* a GitHub-release tarball. Keeps
      `@claude-token/core` private. **Recommended.**
- [ ] **Publish both packages** to npm (`@claude-token/core` + `claude-token`) → simplest build,
      two public packages.

Until then, `pnpm link --global` from `packages/cli` works locally.

## 3. Packaging & distribution

Local `.app` works (`pnpm gui:app`). For actual distribution:

- [ ] **Fix the `installer` script.** `"installer": "electron-builder && pnpm run sign"` signs the
      `.app` **after** the dmg is built, so the dmg would contain the broken-signature app. Move
      ad-hoc signing into an `afterPack` hook so it happens before dmg packaging.
- [ ] **Build and test the dmg** — never run; only `--dir` is proven.
- [ ] **Architectures** — currently host-arch only (arm64). Add x64 or a universal mac build.
- [ ] **Windows** — no `nsis` target configured, and nothing has been built or tested on Windows.
- [ ] **Attach installers to a GitHub Release.**
- [ ] **Verify on a clean machine** — a *downloaded* app is quarantined, unlike a locally built
      one. macOS needs `xattr -dr com.apple.quarantine /Applications/claude-token.app` (Electron
      apps typically show "…is damaged"; right-click→Open stopped working in macOS 15). Windows
      needs SmartScreen → More info → Run anyway.

Signing stays **unsigned/ad-hoc** by decision — paid certs would not remove the first-run warning
at this volume (macOS notarization is $99/yr with no free substitute; Windows EV lost its instant
SmartScreen bypass in 2024).

## 4. Docs & release

- [ ] **There is no README at all.** It needs: what the tool does, CLI + GUI install/usage, the
      explicit caveat that usage numbers are best-effort from an **undocumented** endpoint that may
      change, and the "how to open" bypass for downloaded builds.
- [ ] **Document concurrent CLI + GUI writes** to `tokens.json` (last-writer-wins; fine for a
      single user, but say so).
- [ ] **Cut a release** — version bump, tag, GitHub Release with the installers.

## 5. Known issues / parked

- **`n/a` for the 5-hour window.** Parked until a token actually breaks. When it happens, run
  `node scripts/usage-probe.mjs` and read the `(source: …)` line: `usage-endpoint` means the
  account has no active rolling window (benign — now shown as "not started"); `ratelimit-headers`
  means the token lacks the `user:profile` scope and fell back to the header probe.
- **No exponential backoff on 429.** `usage.ts` sets a flat `USAGE_CACHE_TTL_MS` cooldown per
  account. Adequate so far; revisit if the endpoint starts throttling harder.
- **DevTools console noise** (`Autofill.enable` errors) when the app runs from source — harmless
  Chromium/DevTools chatter. Left as-is by choice; gate `openDevTools` behind an env var if it
  ever becomes annoying.
