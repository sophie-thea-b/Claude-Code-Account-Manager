# CLAUDE.md

## Project Overview

`claude-token` is a small tool for switching between multiple Claude Code subscription logins
by name or index, with a CLI and an Electron dashboard. Swapping an account rewrites **only**
the subscription login token and the cached account profile (email/org shown by `/status`),
leaving all other Claude Code config — MCP auth, settings, history, projects — untouched.
Each switch keeps a credentials backup. Restart Claude Code after switching for the change
to take effect. New accounts are added via a built-in browser sign-in (`new`) that saves
straight into the token store without touching the live login.

## Technology Stack

### Core Technologies
- **Language**: TypeScript (strict), ES modules (`"type": "module"`). Compiled with `tsc`
  (JSX via `react-jsx`); the GUI renderer is bundled with Vite.
- **Runtime**: Node.js `>=18`. The core uses only built-ins (`node:fs`, `node:os`, `node:path`,
  `node:child_process`, global `fetch`) — **zero runtime dependencies**. Front-end deps stay in
  their own package: `ink` + `react` (CLI menu, lazily imported), `electron` + `react`/`react-dom`
  + `vite` (GUI).
- **Package manager**: **pnpm** (workspace). Never use `npm`/`npx` here. `pnpm-lock.yaml` is
  committed; `packageManager` pins the pnpm version.

### Distribution
- **CLI**: `packages/cli` is the `claude-token` bin (`dist/bin.js`); `files` ships `dist/` only.
  It depends on `@claude-token/core` via `workspace:*`, so publishing it to npm requires either
  publishing the core too or bundling core into its `dist` at release time (decided in Phase 5).
- **GUI**: `packages/gui` is `private` — distributed as unsigned GitHub Releases builds, never npm.
- **Versioning**: the three packages share one lockstep version via Changesets (see
  Versioning & releases). The GUI installer filename tracks `packages/gui`'s version.

### Development & Testing
- **Build**: `pnpm build` (runs `pnpm -r run build` in topological order: core → cli → gui).
  **Type-check**: `pnpm typecheck`. **Tests**: `pnpm test` (builds, then `node --test` per package).
- Tests are offline unit tests living beside their package (`packages/core/test`,
  `packages/cli/test`) and run against that package's compiled `dist/`, with global `fetch`
  mocked (no network). No linter.
- `packages/core/src/backend.ts` honors `CLAUDE_TOKEN_BACKEND=file|keychain` for sandboxed runs.
- **No CI/CD or Docker.** `.gitignore` covers `node_modules/`, `dist/`, the renderer bundle,
  the packaged GUI `release/` artifacts, and OS/IDE noise.

## Project Architecture

A pnpm workspace: **one shared core, two front-ends**. Each package owns its own `src/`.

```
Claude-Token-Switcher/
├── pnpm-workspace.yaml        # packages/*
├── tsconfig.base.json         # shared compiler options; each package extends it
├── package.json               # private workspace root: build/typecheck/test/gui/versioning scripts
├── .changeset/                # Changesets config + pending version bumps (lockstep releases)
├── scripts/usage-probe.mjs    # dev probe: real usage for every saved token
└── packages/
    ├── core/                  # @claude-token/core — domain logic, no presentation
    │   ├── src/
    │   │   ├── index.ts       # the package's PUBLIC API barrel (front-ends import this)
    │   │   ├── service.ts     # orchestration; returns data, never prints
    │   │   ├── usage.ts       # gateway to the (undocumented) usage endpoints: fetch + refresh + cache
│   │   ├── oauth.ts       # gateway to the browser sign-in flow: PKCE URL, code exchange, profile
    │   │   ├── credentials.ts # gateway to the live OAuth blob (claudeAiOauth) + backups
    │   │   ├── account.ts     # gateway to the cached account profile in .claude.json
    │   │   ├── backend.ts     # platform credential storage: file vs macOS Keychain
    │   │   ├── store.ts       # the tool's named-token repository (on-disk shape + lookups)
    │   │   ├── config.ts      # filesystem paths + tunables (single source of truth)
    │   │   ├── json.ts        # low-level JSON fs read/write (writes mode 0o600)
    │   │   ├── types.ts       # shared on-disk + display-row type definitions
    │   │   └── errors.ts      # CliError type
    │   └── test/              # offline unit tests (usage gateway; fetch mocked)
    ├── cli/                   # claude-token — the CLI front-end (bin)
    │   ├── src/
    │   │   ├── bin.ts         # bin entry point (shebang) → dist/bin.js
    │   │   ├── cli.ts         # argv parsing, ROUTES table, help text, error handling, exit codes
    │   │   ├── commands.ts    # CLI printers: call the service, render via format.ts
    │   │   ├── format.ts      # output/presentation helpers (labels, bars, countdowns)
    │   │   └── ui/            # Ink (React) components for the interactive menu (.tsx)
    │   │       ├── index.tsx      # runMenu launcher (builds rows, renders <Menu>)
    │   │       ├── Menu.tsx       # container: selection, filter, key handling, layout
    │   │       ├── TokenRow.tsx   # one token row: name + usage bits
    │   │       ├── UsageBit.tsx   # one usage window: colored bar + percent + live reset
    │   │       ├── types.ts       # MenuRow shape
    │   │       └── hooks/         # useNow (ticking clock) · useTokenUsage (loads/refreshes usage)
    │   └── test/              # offline unit tests (format helpers)
    └── gui/                   # claude-token-gui — the Electron front-end (private)
        ├── main.js            # ESM main: BrowserWindow + ipcMain.handle → @claude-token/core
        ├── preload.cjs        # sandboxed CJS: contextBridge → window.claudeToken.*
        ├── index.html         # Vite entry (strict CSP)
        ├── vite.config.ts     # base './' so the bundle loads over file://
        └── src/               # React renderer (.tsx)
            ├── main.tsx       # createRoot → <App/>
            ├── App.tsx        # state, two-stage load, Switch/Refresh, countdown tick
            ├── components/    # Header · TokenCard · UsageBar
            ├── lib/           # api (typed bridge) · format · types (core type re-exports)
            └── global.d.ts    # window.claudeToken declaration
```

The design is layered (ports-and-adapters). **Front-ends import `@claude-token/core`; the core
never imports a front-end.** Every file carries a header comment declaring its one
responsibility; keep those boundaries intact when extending.

```
packages/cli  (presentation)          packages/core  (@claude-token/core)
  bin.ts → cli.ts → commands.ts ─┐
                    ui/ ──────────┼──►  index.ts  (public API barrel)
  format.ts (labels/bars)        │         └─► service.ts  (orchestration; returns data, never prints)
                                 │               ├─► credentials.ts ─► backend.ts
packages/gui  (presentation)     │               ├─► account.ts
  main.js ──ipcMain.handle───────┤               ├─► store.ts
  preload.cjs → src/ (React)     │               ├─► usage.ts  (undocumented usage endpoints)
                                 └──────────────►└─► json.ts · config.ts · types.ts · errors.ts
```

### Package descriptions
- **`packages/core`** — All domain logic, presentation-free. `src/index.ts` is the **only**
  entry front-ends may import (`exports` exposes just `.`); it re-exports `service`, `types`,
  the `LoginSession` type, `CliError`, `BACKUP_DIR`, and `credentialsLocation`. Widen the barrel
  deliberately rather than reaching into internals.
  - **`service.ts`** — The orchestration shared by both front-ends. Composes the gateways + store
    and returns plain, display-safe data objects (no secrets, no printing).
  - **`usage.ts`** — Gateway to the undocumented usage endpoints (fetch, header-probe fallback,
    token refresh, per-account cache).
  - **`oauth.ts`** — Gateway to the browser sign-in flow (PKCE authorize URL, code#state
    exchange, best-effort profile fetch). Lets `new` save an account straight into the store
    without ever touching the live login; the PKCE session lives only in the caller's memory.
  - **`credentials.ts` / `account.ts` / `store.ts`** — The three gateways. Each is the *only*
    module that knows the shape of its respective file (live OAuth blob; cached account profile;
    the named-token store).
  - **`backend.ts`** — Where the live credential blob physically lives per platform.
  - **`config.ts` / `json.ts` / `types.ts` / `errors.ts`** — Shared foundations (see conventions).
- **`packages/cli`** — `bin.ts` is the published shim. `cli.ts` is the only layer that prints
  errors and sets `process.exitCode`; it maps names + aliases via `ROUTES`, renders `HELP`, and
  launches the menu. `commands.ts` holds the printers (all user-facing wording; no orchestration).
  `ui/` is the interactive Ink dashboard for bare `claude-token` (TTY only), lazily imported so
  non-interactive commands don't pay for React.
- **`packages/gui`** — Electron dashboard. `main.js` is the only process with Node/core access and
  exposes 10 `ipcMain.handle` channels (`tokens:list|swap|register|remove|rename`, `current:get`,
  `usage:all|refresh`, `login:begin|complete`), each wrapping the service in an
  `{ ok, data | error }` envelope. The browser sign-in's PKCE session is held in the main
  process only; the renderer sees just the pasted approval code and display-safe results.
  `preload.cjs` bridges a fixed method whitelist onto `window.claudeToken`. The renderer is plain
  React and never sees Node or a raw token.

## Development Practices

### Commands
Defined in the `ROUTES` table and `HELP` text in `packages/cli/src/cli.ts`; printed by
`commands.ts`; orchestrated by the core's `service.ts`.

| Command | Aliases | Action |
|---|---|---|
| *(no args)* | — | Interactive Ink menu (in a TTY): live 5h/weekly usage, arrow + Enter to switch, type-to-filter, `ctrl+r` refresh |
| `<name\|index>` | — | Bare name/index switches directly (shorthand for `swap`) |
| `usage` | — | Non-interactive: print 5h + weekly limits + resets for every token |
| `register <name>` | — | Register the current live login (token + profile) under a name; re-snapshots in place under the same name, and reports (no duplicate) if that account is already registered under another name |
| `new <name>` | `login` | Browser sign-in to another account; saves it without touching the current login |
| `list` | `ls` | List saved tokens in aligned columns; `*` marks the active one |
| `swap <name\|index>` | `change`, `use`, `switch` | Switch the active login |
| `current` | — | Show the active login |
| `rename <name\|idx> <new>` | — | Rename a saved token |
| `remove <name\|index>` | `rm`, `delete` | Delete a saved token |

To add a command: add the orchestration to `service.ts` (returning a data object) and export it
from the core barrel, write a thin printer in `commands.ts`, then wire the name (and any aliases)
into `ROUTES` in `cli.ts`. Keep all printing and exit-code handling in the CLI layer. Expose it to
the GUI by adding an `ipcMain.handle` channel + a `preload.cjs` method.

### Data & Storage
Three distinct on-disk stores, each behind a dedicated gateway. All paths live in
`packages/core/src/config.ts` (which honours `CLAUDE_CONFIG_DIR`) — **never hardcode a path.**

1. **Live OAuth token** (`claudeAiOauth`) — `~/.claude/.credentials.json` on Windows/Linux,
   or the macOS login Keychain item `"Claude Code-credentials"`. Reached only via
   `credentials.ts`, which delegates physical storage to `backend.ts`.
2. **Cached account profile** (`oauthAccount`, `userID`) — `~/.claude.json`. Reached only via
   `account.ts`. This is what makes `/status` show the right email/org, so a swap must move
   it together with the token.
3. **The tool's own named-token store** — `~/.claude-token/tokens.json`; backups in
   `~/.claude-token/backups/` (kept to `MAX_BACKUPS = 20`, oldest pruned). Reached only via
   `store.ts`. An entry is `{ name, oauth, account, savedAt, lastUsedAt? }` where `account` is
   `{ oauthAccount, userID }` or `null` and `lastUsedAt` is the last moment the entry was the
   active login as observed by this tool (absent for accounts added via `new` and never
   switched to).

**Identity matching (key invariant):** Claude Code rotates both access and refresh tokens
during use, so `store.ts indexOfCurrent` matches a live login to a stored entry by the
stable `account.oauthAccount.accountUuid` first, falling back to token equality only for
entries saved without a profile. `swap` therefore also re-syncs the outgoing account's live
token back into the store before overwriting, so nothing rotated mid-session is lost. The same
identity match keeps one entry per account: `register` reports it (no duplicate) when the live
account is already saved under another name, and `new` updates that existing entry instead.

### macOS Keychain backend
`backend.ts` uses the `security(1)` CLI on macOS. When editing it, preserve two safeguards:
secrets are fed via stdin (`security -i`) so they never appear in the process list, and
values are escaped through `securityQuote`. Older macOS setups store credentials in the file
instead of the Keychain, so both read and write fall back to `fileBackend` when the Keychain
item is absent. Shelling out to `security` also means the Keychain ACL is bound to `security`
itself, so the GUI gets the same behaviour as the CLI without a new per-app prompt.

### Versioning & releases
`@claude-token/core`, `claude-token` (CLI), and `claude-token-gui` share one lockstep version,
managed with Changesets. `.changeset/config.json` puts all three in a `fixed` group so they
always bump together to the same version; `commit: false` means the tool edits files but never
commits or tags. The private workspace root is not versioned by Changesets, so its
`package.json` version is cosmetic and unused.

- `pnpm changeset` records a change as a markdown file in `.changeset/` (bump level + summary).
- `pnpm version:packages` runs `changeset version` (bumps the three package versions together)
  then `scripts/consolidate-changelog.mjs`, which merges the per-package changelogs Changesets
  emits into a single root `CHANGELOG.md` and deletes them. The root file is the durable history:
  the script drops internal dependency-bump entries, dedups identical bullets, and re-merges
  against the existing root, so it is idempotent and the per-package files stay transient.
- Rebuild afterwards. The GUI installer filename (`claude-token Setup <version>.exe`) follows
  `packages/gui`'s version, so bumping is what changes it.

### Conventions to follow
- **Import the core only through `@claude-token/core`.** No relative paths into another package,
  no deep imports past the barrel. The core never imports a front-end.
- **Keep orchestration in `service.ts` and printing in the front-end.** The service returns
  plain, secret-free data objects and never prints; the CLI printers render those via
  `format.ts`, and the GUI renders them in React. This is what lets both share one code path.
- **Tokens never cross a boundary they don't need to.** The service returns display-safe rows
  (`EntryRow`, `UsageEntryResult`, …) with no access/refresh tokens; the GUI's renderer must only
  ever receive those. Don't add an IPC channel that returns a raw `OAuthBlob`.
- **Shared types live in `packages/core/src/types.ts`.** The on-disk shapes (`OAuthBlob`,
  `AccountProfile`, `StoreEntry`, …) and the display-safe `EntryRow` are defined once there.
- **Route all JSON fs work through `json.ts`** (`readJson` / `writeJson` / `exists` / `clone`).
  `writeJson` deliberately writes `mode: 0o600` because these files hold credentials — don't
  reintroduce raw `fs`/`JSON` calls elsewhere.
- **Throw `CliError`** (from `errors.ts`), not a generic `Error`, for expected user-facing
  failures. Only `cli.ts` (and the GUI's IPC envelope) catches and reports them; an unexpected
  error rethrows and surfaces a stack trace.
- **Render tokens only through `format.ts`** (`subscriptionLabel`, `accountLabel`, `savedStatus`,
  `describeEntry`, `entryRow`) so `list` output and one-line descriptions never drift apart. The
  display fallbacks (`unknown`, `(no profile)`) live here; the service passes raw values (or
  `null`). No inline formatting in `commands.ts`.
- **Keep file-shape knowledge inside its gateway.** `credentials.ts` owns `claudeAiOauth`;
  `account.ts` owns `oauthAccount`/`userID`; `store.ts` owns the token-store shape. Both
  `applyOauth` and `applyAccountProfile` edit only their specific fields and leave the rest
  of each file untouched — that is what "switch only the login" means.

## Running & Verifying
- Build first: `pnpm build`, then run `node packages/cli/dist/bin.js <command>` (or the linked
  `claude-token` bin). `pnpm typecheck` checks types without emitting.
- **GUI**: `pnpm gui` builds every package and launches Electron. `pnpm gui:dev` launches it
  against the Vite dev server instead (renderer edits hot-reload; main/preload edits need a
  relaunch, core edits a core rebuild).
- To exercise safely without touching the real Claude Code config, override `HOME` (and/or
  `CLAUDE_CONFIG_DIR`) to a scratch location and force the file backend with
  `CLAUDE_TOKEN_BACKEND=file`. Note the token store path derives from `HOME`, so overriding
  `HOME` is what fully sandboxes it (config.ts derives every path from `os.homedir()`).
- Beyond the offline unit tests (`pnpm test`), verify switch/keychain behavior by driving the
  affected command and inspecting `~/.claude-token/tokens.json`, the backups directory, and the
  credential store. `node scripts/usage-probe.mjs` prints real per-token usage (plus the data
  `source`) for diagnosing the usage gateway.
