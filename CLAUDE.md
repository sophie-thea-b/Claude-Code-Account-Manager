# CLAUDE.md

## Project Overview

`claude-token` is a small command-line tool for switching between multiple Claude Code
subscription logins by name or index. Swapping an account rewrites **only** the
subscription login token and the cached account profile (email/org shown by `/status`),
leaving all other Claude Code config — MCP auth, settings, history, projects — untouched.
Each switch keeps a credentials backup. Restart Claude Code after switching for the change
to take effect.

## Technology Stack

### Core Technologies
- **Language**: TypeScript (strict), ES modules (`"type": "module"`). Compiled to JS with `tsc`
  (JSX via `react-jsx` for the Ink menu).
- **Runtime**: Node.js `>=18`. Core logic uses only built-ins (`node:fs`, `node:os`, `node:path`,
  `node:child_process`, global `fetch`). Runtime deps: `ink` + `react` — used **only** by the
  interactive menu, which is loaded lazily so non-interactive commands don't pay for them.
- **Dev dependencies**: `typescript`, `@types/node`, `@types/react`. `package-lock.json` is committed.

### Distribution
- Published as a `bin` package: `claude-token` → `dist/bin.js` (compiled; see `package.json`).
- `files` whitelist ships `dist/` only (compiled `.js` + `.d.ts`); built on publish via
  the `prepublishOnly` script.

### Development & Testing
- **Build**: `pnpm run build` (`tsc` → `dist/`). **Type-check only**: `pnpm run typecheck`
  (`tsc --noEmit`). `dist/` is git-ignored and produced by the build.
- **Tests**: `pnpm test` (builds, then `node --test`) runs offline unit tests in `test/*.test.mjs`
  — the usage-gateway logic and format helpers, with global `fetch` mocked (no network). No linter.
  `src/core/backend.ts` honors `CLAUDE_TOKEN_BACKEND=file|keychain` for sandboxed runs.
- **No CI/CD or Docker.** `.gitignore` covers `node_modules/`, `dist/`, and OS/IDE noise.

## Project Architecture

```
Claude-Token-Switcher/
├── package.json
├── tsconfig.json          # strict; compiles src/ → dist/ (nodenext ESM, react-jsx)
└── src/
    ├── core/              # reusable domain logic (no presentation); the GUI will share this
    │   ├── service.ts     # orchestration; returns data, never prints
    │   ├── usage.ts       # gateway to the (undocumented) usage endpoints: fetch + refresh + cache
    │   ├── credentials.ts # gateway to the live OAuth blob (claudeAiOauth) + backups
    │   ├── account.ts     # gateway to the cached account profile in .claude.json
    │   ├── backend.ts     # platform credential storage: file vs macOS Keychain
    │   ├── store.ts       # the tool's named-token repository (on-disk shape + lookups)
    │   ├── config.ts      # filesystem paths + tunables (single source of truth)
    │   ├── json.ts        # low-level JSON fs read/write (writes mode 0o600)
    │   ├── types.ts       # shared on-disk + display-row type definitions
    │   └── errors.ts      # CliError type
    └── cli/               # the CLI app (presentation only; imports core, never vice-versa)
        ├── bin.ts         # bin entry point (shebang) → dist/cli/bin.js
        ├── cli.ts         # argv parsing, ROUTES table, help text, error handling, exit codes
        ├── commands.ts    # CLI printers: call the service, render via format.ts
        ├── format.ts      # output/presentation helpers (labels, bars, countdowns)
        └── ui/            # Ink (React) components for the interactive menu (.tsx)
            ├── index.tsx      # runMenu launcher (builds rows, renders <Menu>)
            ├── Menu.tsx       # container: selection, filter, key handling, layout
            ├── TokenRow.tsx   # one token row: name + usage bits
            ├── UsageBit.tsx   # one usage window: colored bar + percent + live reset
            ├── types.ts       # MenuRow shape
            └── hooks/         # React hooks (.ts)
                ├── useNow.ts        # ticking clock for live countdowns
                └── useTokenUsage.ts # loads + refreshes token usage
```

The design is layered (ports-and-adapters), split into a presentation-free **core** and the
**cli** app. `cli/` imports `core/`; `core/` never imports `cli/`. Every file carries a header
comment declaring its one responsibility; keep those boundaries intact when extending.

```
src/cli/  (presentation)                 src/core/  (reusable logic — shared with the GUI)
  bin.ts → cli.ts → commands.ts ──┐
                    menu.tsx ──────┼──►  service.ts   (orchestration; returns data, never prints)
  format.ts (labels/bars)         │           ├─► credentials.ts ─► backend.ts
                                  │           ├─► account.ts
                                  └──────────►├─► store.ts
                                              ├─► usage.ts   (undocumented usage endpoints)
                                              └─► json.ts · config.ts · types.ts · errors.ts
```

### Folder / file descriptions
- **`src/cli/bin.ts`** — Executable shim (shebang); the published bin (`dist/cli/bin.js`).
  Imports `run` from `cli.ts`.
- **`src/cli/cli.ts`** — The only layer that prints errors and sets `process.exitCode`. Maps
  command names + aliases to handlers via the `ROUTES` table; renders `HELP`; launches the menu.
- **`src/cli/commands.ts`** — CLI printers (`add`, `list`, `swap`, `current`, `remove`,
  `renameToken`, `usage`). Each calls the matching `service.ts` function and renders via
  `format.ts`. All console output and user-facing wording lives here; no orchestration.
- **`src/cli/ui/`** — The interactive Ink dashboard for bare `claude-token` (TTY only):
  `index.tsx` launches it, `Menu.tsx` is the container, `TokenRow`/`UsageBit` render rows, and
  `hooks/` holds `useNow` (live tick) + `useTokenUsage` (data). `.tsx` components live here, kept
  apart from the CLI's plain-`.ts` app files.
- **`src/cli/format.ts`** — All presentation helpers (labels, usage bars, reset countdowns).
- **`src/core/service.ts`** — The orchestration layer shared by the CLI and (later) the GUI.
  Composes the gateways + store and returns plain, display-safe data objects (no secrets, no
  printing). This is what a front-end imports.
- **`src/core/usage.ts`** — Gateway to the undocumented usage endpoints (fetch, header-probe
  fallback, token refresh, per-account cache).
- **`src/core/credentials.ts` / `account.ts` / `store.ts`** — The three gateways. Each is the
  *only* module that knows the shape of its respective file (live OAuth blob; cached account
  profile; the named-token store).
- **`src/core/backend.ts`** — Where the live credential blob physically lives per platform.
- **`src/core/config.ts` / `json.ts` / `types.ts` / `errors.ts`** — Shared foundations
  (see conventions below).

## Development Practices

### Commands
Defined in the `ROUTES` table and `HELP` text in `src/cli.ts`; printed by `src/commands.ts`;
orchestrated by `src/service.ts`.

| Command | Aliases | Action |
|---|---|---|
| *(no args)* | — | Interactive Ink menu (in a TTY): live 5h/weekly usage, arrow + Enter to switch, type-to-filter, `ctrl+r` refresh |
| `<name\|index>` | — | Bare name/index switches directly (shorthand for `swap`) |
| `usage` | — | Non-interactive: print 5h + weekly limits + resets for every token |
| `add <name>` | `save` | Snapshot the current live login (token + profile) and save/update it under a name |
| `list` | `ls` | List saved tokens in aligned columns; `*` marks the active one |
| `swap <name\|index>` | `change`, `use`, `switch` | Switch the active login |
| `current` | — | Show the active login |
| `rename <name\|idx> <new>` | — | Rename a saved token |
| `remove <name\|index>` | `rm`, `delete` | Delete a saved token |

To add a command: add the orchestration to `service.ts` (returning a data object), write a thin
printer in `commands.ts`, then wire the name (and any aliases) into `ROUTES` in `cli.ts`. Keep
all printing and exit-code handling in the CLI layer.

### Data & Storage
Three distinct on-disk stores, each behind a dedicated gateway. All paths live in
`src/config.ts` (which honours `CLAUDE_CONFIG_DIR`) — **never hardcode a path.**

1. **Live OAuth token** (`claudeAiOauth`) — `~/.claude/.credentials.json` on Windows/Linux,
   or the macOS login Keychain item `"Claude Code-credentials"`. Reached only via
   `credentials.ts`, which delegates physical storage to `backend.ts`.
2. **Cached account profile** (`oauthAccount`, `userID`) — `~/.claude.json`. Reached only via
   `account.ts`. This is what makes `/status` show the right email/org, so a swap must move
   it together with the token.
3. **The tool's own named-token store** — `~/.claude-token/tokens.json`; backups in
   `~/.claude-token/backups/` (kept to `MAX_BACKUPS = 20`, oldest pruned). Reached only via
   `store.ts`. An entry is `{ name, oauth, account, savedAt }` where `account` is
   `{ oauthAccount, userID }` or `null`.

**Identity matching (key invariant):** Claude Code rotates both access and refresh tokens
during use, so `store.ts indexOfCurrent` matches a live login to a stored entry by the
stable `account.oauthAccount.accountUuid` first, falling back to token equality only for
entries saved without a profile. `swap` therefore also re-syncs the outgoing account's live
token back into the store before overwriting, so nothing rotated mid-session is lost.

### macOS Keychain backend
`backend.ts` uses the `security(1)` CLI on macOS. When editing it, preserve two safeguards:
secrets are fed via stdin (`security -i`) so they never appear in the process list, and
values are escaped through `securityQuote`. Older macOS setups store credentials in the file
instead of the Keychain, so both read and write fall back to `fileBackend` when the Keychain
item is absent.

### Conventions to follow
- **Keep orchestration in `service.ts` and printing in `commands.ts`.** The service returns
  plain, secret-free data objects and never prints; the CLI printers render those via
  `format.ts`. This is what lets the CLI and the GUI share one code path.
- **Shared types live in `src/types.ts`.** The on-disk shapes (`OAuthBlob`, `AccountProfile`,
  `StoreEntry`, …) and the display-safe `EntryRow` are defined once there.
- **Route all JSON fs work through `src/json.ts`** (`readJson` / `writeJson` / `exists` /
  `clone`). `writeJson` deliberately writes `mode: 0o600` because these files hold
  credentials — don't reintroduce raw `fs`/`JSON` calls elsewhere.
- **Throw `CliError`** (from `src/errors.ts`), not a generic `Error`, for expected
  user-facing failures. Only `cli.ts` catches and prints them; an unexpected error rethrows
  and surfaces a stack trace.
- **Render tokens only through `src/format.ts`** (`subscriptionLabel`, `accountLabel`,
  `savedStatus`, `describeEntry`, `entryRow`) so `list` output and one-line descriptions
  never drift apart. The display fallbacks (`unknown`, `(no profile)`) live here; the service
  passes raw values (or `null`). No inline formatting in `commands.ts`.
- **Keep file-shape knowledge inside its gateway.** `credentials.ts` owns `claudeAiOauth`;
  `account.ts` owns `oauthAccount`/`userID`; `store.ts` owns the token-store shape. Both
  `applyOauth` and `applyAccountProfile` edit only their specific fields and leave the rest
  of each file untouched — that is what "switch only the login" means.

## Running & Verifying
- Build first: `pnpm run build`, then run `node dist/cli/bin.js <command>` (or the linked
  `claude-token` bin). `pnpm run typecheck` checks types without emitting.
- To exercise safely without touching the real Claude Code config, override `HOME` (and/or
  `CLAUDE_CONFIG_DIR`) to a scratch location and force the file backend with
  `CLAUDE_TOKEN_BACKEND=file`. Note the token store path derives from `HOME`, so overriding
  `HOME` is what fully sandboxes it (config.ts derives every path from `os.homedir()`).
- Beyond the offline unit tests (`pnpm test`), verify switch/keychain behavior by driving the
  affected command and inspecting `~/.claude-token/tokens.json`, the backups directory, and the
  credential store.
