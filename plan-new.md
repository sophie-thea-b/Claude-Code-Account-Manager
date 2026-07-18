# Plan: delete/rename in the GUI, built-in OAuth login, last-used dates

## Research summary (current state)

- The core service already implements everything features 1 and 3 need: `removeEntry`,
  `renameEntry` exist, are exported through the barrel, have IPC channels
  (`tokens:remove`, `tokens:rename`) and preload methods (`api.remove`, `api.rename`).
  Nothing in the GUI renderer calls them, and the Ink menu is switch-only. So features 1
  and 3 are pure front-end work.
- The add-flow problem (feature 2) is real and structural. `swapTo` protects the outgoing
  account by re-syncing its rotated live tokens into the store before overwriting, but
  `/login` inside Claude Code bypasses claude-token entirely: the live credentials are
  replaced and the previous account's store entry is left holding stale, possibly-revoked
  tokens. Decision: instead of guarding the manual flow, claude-token performs the OAuth
  login itself, so adding an account never touches the live login at all.
- Claude's OAuth flow is community-documented and this repo already uses half of it:
  `config.ts` carries the client id and token URL, and `usage.ts` already exchanges
  refresh tokens against it. The missing piece is the authorize + code-exchange leg.
- `lastUsedAt` (feature 4) does not exist anywhere: `StoreEntry` has only `savedAt`,
  which `syncEntry` bumps on every swap-away, so today it means "last snapshot time".

## Feature 1: delete tokens in the GUI

Wire the existing `api.remove` into the dashboard.

- `TokenCard.tsx`: add a small overflow area on the card head (Rename / Delete). Delete
  shows an inline confirm on the card itself (Delete "name"? Delete / Cancel), no native
  dialog. Deleting the active entry is allowed; it only forgets the saved copy and does
  not log anything out. Make that clear in the confirm text.
- `App.tsx`: `onRemove(name)` calls `api.remove(name)`, then reloads the base list and
  drops the entry's usage from the map. Errors surface in the existing error banner.

## Feature 2: built-in OAuth login ("add a new account")

### Why the manual flow is risky

Being on saved account A (tokens rotated since save), running `claude` + `/login` to B
destroys A's only up-to-date tokens: the live blob now holds B, and A's store entry is
stale. Refresh tokens rotate, so the stale entry may no longer be refreshable.

### Design: claude-token runs the OAuth flow itself

The new account's tokens go straight into the store. The live login is never read,
written, or restarted; there is no sync-out step and no overwrite hazard.

Flow (verified against community documentation; same client id the repo already uses):

1. **Begin.** Generate a PKCE verifier, its S256 challenge, and a random state. Build
   the authorize URL: `https://claude.ai/oauth/authorize` with `code=true` (manual paste
   flow), `client_id` (existing `OAUTH_CLIENT_ID`), `response_type=code`,
   `redirect_uri=https://platform.claude.com/oauth/code/callback`,
   `scope=user:profile user:inference user:sessions:claude_code user:mcp_servers`,
   `code_challenge`, `code_challenge_method=S256`, `state`. Open it in the browser.
2. **Paste.** After approval the callback page shows a paste code shaped
   `<code>#<state>`. The user pastes it into the CLI prompt or the GUI modal.
3. **Exchange.** POST `OAUTH_TOKEN_URL` (already in config.ts), form-encoded:
   `grant_type=authorization_code`, `code` (part before `#`), `state`, `redirect_uri`,
   `client_id`, `code_verifier`. Response: `access_token` (~8h), `refresh_token`,
   `expires_in`.
4. **Profile.** The token response carries no identity, so fetch the account profile
   (accountUuid, email, org) from the oauth profile endpoint with the new access token
   and the oauth beta header, the same style usage.ts uses. This builds the
   `oauthAccount` blob that makes `/status` show the right email after a swap.
   `subscriptionType` comes from the profile if present, else stays null ("unknown")
   until a later refresh reveals it. Exact response shape gets verified during
   implementation with a dev probe in the style of `scripts/usage-probe.mjs`.
5. **Save.** Upsert under `<name>`. The entry is immediately swappable. If the identity
   matches an already-saved entry, update it and say so instead of duplicating.

New core module `oauth.ts`, a gateway to the login endpoints alongside usage.ts:

- `beginLogin(): { url, verifier, state }`
- `exchangeCode(pasted, verifier, state): Promise<OAuthBlob>` (parses `code#state`,
  validates state, maps HTTP errors to CliError)
- `fetchProfile(accessToken): Promise<AccountProfile | null>`

config.ts gains `OAUTH_AUTHORIZE_URL`, `OAUTH_REDIRECT_URI`, `OAUTH_SCOPES`,
`OAUTH_PROFILE_URL`. service.ts gains `startLogin()` and
`completeLogin(name, pastedCode, session)` returning a display-safe result; the PKCE
session (verifier + state) is held by the caller and never persisted.

CLI: new `new <name>` command (alias `login`) in ROUTES + HELP. Prints the URL, opens
the browser (platform open command; the printed URL is the fallback), prompts for the
pasted code via readline, saves, reports.

GUI: an "Add account" button in the Header opens a modal: "Open sign-in page" button,
paste field, name field. Two new IPC channels: `login:begin` (creates the PKCE session
in the main process, opens the browser via `shell.openExternal`, returns nothing
secret) and `login:complete` (name + pasted code in, display-safe result out). The
verifier and state never leave the main process; the renderer sees only display data.
The pasted grant code passing renderer to main is fine: single-use, short-lived, and
useless without the verifier.

Failure modes: a bad or expired paste code surfaces as a CliError with a retry prompt;
the endpoints are undocumented, so if the flow ever breaks, the manual fallback stays
documented (log in via claude, then `claude-token add <name>`, ideally swapping to a
saved entry first so nothing is stale). Tokens obtained this way behave like Claude
Code's own: the existing `refreshAccessToken` path already proves the refresh leg.

### The "restart Claude Code" discrepancy

Observed: swap while a claude session is open in the same terminal, continue the
session, and you are on the new token with nothing corrupted, while the docs say
restart. Plausible explanation: Claude Code reads credentials from disk per request (or
re-reads them frequently) rather than caching the token for the session. The docs'
warning targets the other direction: a session holding the old token in memory could
refresh it mid-session and write the old account's blob back over the swapped-in one.

Experiment to settle it (manual, ~10 minutes, two saved accounts):

1. Open a claude session on A. In another terminal `claude-token swap B`.
2. In the open session run `/status` and one prompt; then inspect the credentials file:
   which accountUuid does it hold, and did usage accrue to A or B?
3. Leave a session open across an access-token expiry after a swap and check whether
   the file gets rewritten with the old account.

Outcome drives a docs-only change: CLAUDE.md, HELP text, and the GUI switch notice
either keep the restart warning, soften it, or drop it. Until then, keep the cautious
wording.

## Feature 3: rename tokens in the GUI

- `TokenCard.tsx`: Rename turns the name into a text input prefilled with the current
  name. Enter saves via `api.rename(oldName, newName)`, Escape cancels. Duplicate-name
  errors from the service surface in the error banner.
- `App.tsx`: `onRename` calls the API, reloads the base list, and re-keys the usage map
  entry from the old name to the new one.

## Feature 4: last-used date

Semantics: `lastUsedAt` = the last time this entry was the active login as far as the
tool observed. Notably, an account added via the OAuth flow but never swapped to shows
"never", which is accurate. Updated at three points via one new store helper:

- `addCurrent`: the snapshot being saved is live right now.
- swap-in: the target becomes active.
- sync-away (`syncEntry` caller in swap): the outgoing entry was in use until now.

Changes:

- `types.ts`: `StoreEntry.lastUsedAt?: number`; `EntryRow.lastUsedAt: number | null`.
  Entries saved before this feature display "never" via the format.ts fallback; no
  migration.
- `store.ts`: `touchLastUsed(store, index, at)`; called from the service at the points
  above. `savedAt` keeps its current meaning (last snapshot time).
- `service.ts`: `toRow` includes `lastUsedAt`.
- CLI `format.ts`: relative-time helper ("2h ago", "3d ago", "never"); shown in `list`
  and `current`.
- GUI: shown in the card meta line, exact date on hover via `title`.

## Test plan

- New `oauth.test.mjs` (offline, fetch mocked, like usage.test.mjs): authorize URL
  carries challenge/state and no secrets; `exchangeCode` sends the right form body,
  splits `code#state`, rejects a state mismatch, maps 400/401 to CliError; profile
  response maps to `AccountProfile`; missing profile degrades to null.
- `service.test.mjs`: `completeLogin` saves a new entry without touching the live
  credentials file; matching an existing identity updates instead of duplicating;
  `lastUsedAt` set on add, bumped on swap for both target and outgoing, absent for
  OAuth-added entries.
- `store.test.mjs`: `touchLastUsed`.
- CLI `format.test.mjs`: relative-time helper cases.
- Live verification during implementation: a dev probe against the real endpoints with
  a throwaway login to confirm the token + profile response shapes, then `pnpm gui:dev`
  for the modal and a `pnpm gui` preflight (strict CSP, since the flow adds no renderer
  network access, only IPC).

## Order of work

1. Core: `lastUsedAt` + `touchLastUsed`, with tests. (Independent and small.)
2. Core: `oauth.ts` gateway + config constants + service `startLogin`/`completeLogin`,
   with tests; verify response shapes with the dev probe.
3. CLI: `new` command + last-used column + HELP.
4. GUI: delete + rename on TokenCard; last-used in meta.
5. GUI: Add-account modal + `login:begin`/`login:complete` channels + preload methods.
6. Run the restart-discrepancy experiment; settle wording in CLAUDE.md, HELP, and the
   GUI switch notice.
7. Docs: CLAUDE.md command table, architecture notes (new oauth gateway, store field).

## Open questions

1. Command name: `new` (alias `login`) is proposed for the OAuth flow, keeping `add` as
   "snapshot the current live login".
2. Should the Ink menu also get delete/rename keys? Proposed: not in this round; the
   CLI commands and GUI cover it, and the menu stays a fast switcher.
3. Auto-sync on every claude-token invocation (silently re-sync the live login's
   rotated tokens into its entry on any command) would shrink staleness for people who
   still use manual `/login`. Proposed: skip for now; with the OAuth flow, manual
   `/login` is no longer needed, and `swap` already syncs at the moment that matters.
