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
- **Language**: Plain JavaScript, ES modules (`"type": "module"`). No TypeScript.
- **Runtime**: Node.js `>=18`. Uses only built-ins (`node:fs`, `node:os`, `node:path`, `node:child_process`).
- **Framework / dependencies**: **None.** Zero runtime and dev dependencies; no lockfile, no `node_modules`.

### Distribution
- Published as a `bin` package: `claude-token` → `cli.mjs` (see `package.json`).
- `files` whitelist ships `cli.mjs` and `src/` only.

### Development & Testing
- **No build step, bundler, or transpiler** — the CLI runs directly from source via Node.
- **No test suite, linter, or type checker** exists. `src/backend.js` reads
  `CLAUDE_TOKEN_BACKEND=file|keychain` to force a backend (intended for testing), but no
  test harness is present.
- **No CI/CD, Docker, or `.npmrc`/`.gitignore` at the repo root.** The working tree is not
  currently a git repository.

## Project Architecture

```
Claude-Token-Switcher/
├── cli.mjs            # bin entry point (shebang); calls run(process.argv.slice(2))
├── package.json
└── src/
    ├── cli.js         # argv parsing, ROUTES table, help text, error handling, exit codes
    ├── commands.js    # command handlers; orchestrates the modules below
    ├── credentials.js # gateway to the live OAuth blob (claudeAiOauth) + backups
    ├── account.js     # gateway to the cached account profile in .claude.json
    ├── backend.js     # platform credential storage: file vs macOS Keychain
    ├── store.js       # the tool's named-token repository (on-disk shape + lookups)
    ├── config.js      # filesystem paths + tunables (single source of truth)
    ├── format.js      # all output/presentation helpers
    ├── json.js        # low-level JSON fs read/write (writes mode 0o600)
    └── errors.js      # CliError type
```

The design is layered (ports-and-adapters). Every file carries a header comment declaring
its one responsibility; keep those boundaries intact when extending.

```
cli.js  (routing, printing, exit codes)
  └─> commands.js  (orchestration only)
        ├─> credentials.js ─┐
        ├─> account.js ─────┼─> json.js   (all fs-JSON goes through here)
        ├─> store.js ───────┘
        ├─> backend.js  (credentials.js delegates physical storage here)
        └─> format.js   (rendering)
  config.js  (paths/tunables, imported widely)   errors.js  (CliError)
```

### Folder / file descriptions
- **`cli.mjs`** — Executable shim. Imports `run` from `src/cli.js`.
- **`src/cli.js`** — The only layer that prints errors and sets `process.exitCode`. Maps
  command names + aliases to handlers via the `ROUTES` table; renders `HELP`.
- **`src/commands.js`** — Handlers (`add`, `list`, `swap`, `current`, `remove`,
  `renameToken`). Holds no file-shape knowledge and no ad-hoc formatting — it composes the
  gateways, the store, and the formatter.
- **`src/credentials.js` / `src/account.js` / `src/store.js`** — The three gateways. Each is
  the *only* module that knows the shape of its respective file (live OAuth blob; cached
  account profile; the named-token store).
- **`src/backend.js`** — Where the live credential blob physically lives per platform.
- **`src/config.js` / `src/format.js` / `src/json.js` / `src/errors.js`** — Shared
  foundations (see conventions below).

## Development Practices

### Commands
Defined in the `ROUTES` table and `HELP` text in `src/cli.js`; implemented in `src/commands.js`.

| Command | Aliases | Action |
|---|---|---|
| `add <name>` | `save` | Snapshot the current live login (token + profile) and save/update it under a name |
| `list` | `ls` | List saved tokens in aligned columns; `*` marks the active one |
| `swap <name\|index>` | `change`, `use`, `switch` | Switch the active login |
| `current` | — | Show the active login |
| `rename <name\|idx> <new>` | — | Rename a saved token |
| `remove <name\|index>` | `rm`, `delete` | Delete a saved token |

To add a command: write a handler in `commands.js`, then wire the name (and any aliases)
into `ROUTES` in `cli.js`. Keep all printing and exit-code handling in `cli.js`.

### Data & Storage
Three distinct on-disk stores, each behind a dedicated gateway. All paths live in
`src/config.js` (which honours `CLAUDE_CONFIG_DIR`) — **never hardcode a path.**

1. **Live OAuth token** (`claudeAiOauth`) — `~/.claude/.credentials.json` on Windows/Linux,
   or the macOS login Keychain item `"Claude Code-credentials"`. Reached only via
   `credentials.js`, which delegates physical storage to `backend.js`.
2. **Cached account profile** (`oauthAccount`, `userID`) — `~/.claude.json`. Reached only via
   `account.js`. This is what makes `/status` show the right email/org, so a swap must move
   it together with the token.
3. **The tool's own named-token store** — `~/.claude-token/tokens.json`; backups in
   `~/.claude-token/backups/` (kept to `MAX_BACKUPS = 20`, oldest pruned). Reached only via
   `store.js`. An entry is `{ name, oauth, account, savedAt }` where `account` is
   `{ oauthAccount, userID }` or `null`.

**Identity matching (key invariant):** Claude Code rotates both access and refresh tokens
during use, so `store.js indexOfCurrent` matches a live login to a stored entry by the
stable `account.oauthAccount.accountUuid` first, falling back to token equality only for
entries saved without a profile. `swap` therefore also re-syncs the outgoing account's live
token back into the store before overwriting, so nothing rotated mid-session is lost.

### macOS Keychain backend
`backend.js` uses the `security(1)` CLI on macOS. When editing it, preserve two safeguards:
secrets are fed via stdin (`security -i`) so they never appear in the process list, and
values are escaped through `securityQuote`. Older macOS setups store credentials in the file
instead of the Keychain, so both read and write fall back to `fileBackend` when the Keychain
item is absent.

### Conventions to follow
- **Route all JSON fs work through `src/json.js`** (`readJson` / `writeJson` / `exists` /
  `clone`). `writeJson` deliberately writes `mode: 0o600` because these files hold
  credentials — don't reintroduce raw `fs`/`JSON` calls elsewhere.
- **Throw `CliError`** (from `src/errors.js`), not a generic `Error`, for expected
  user-facing failures. Only `cli.js` catches and prints them; an unexpected error rethrows
  and surfaces a stack trace.
- **Render tokens only through `src/format.js`** (`subscriptionLabel`, `accountLabel`,
  `savedStatus`, `describeEntry`, `entryRow`) so `list` output and one-line descriptions
  never drift apart. No inline formatting in `commands.js`.
- **Keep file-shape knowledge inside its gateway.** `credentials.js` owns `claudeAiOauth`;
  `account.js` owns `oauthAccount`/`userID`; `store.js` owns the token-store shape. Both
  `applyOauth` and `applyAccountProfile` edit only their specific fields and leave the rest
  of each file untouched — that is what "switch only the login" means.

## Running & Verifying
- Run locally: `node cli.mjs <command>` (or `./cli.mjs` — it has a shebang).
- To exercise safely without touching the real Claude Code config, point it at a scratch
  location with `CLAUDE_CONFIG_DIR=/tmp/claude-test` and/or force a backend with
  `CLAUDE_TOKEN_BACKEND=file`.
- There are no automated tests to run; verify changes by driving the affected command and
  inspecting `~/.claude-token/tokens.json`, the backups directory, and the credential store.
