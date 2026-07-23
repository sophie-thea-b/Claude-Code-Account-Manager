# claude-token

Switch between multiple Claude Code subscription logins - by name or index, from a CLI or a
desktop dashboard. Handy when you juggle more than one Claude account (personal, work, a client's)
and don't want to sign out and back in every time.

- **Safe swaps** - only the login token and the account profile shown by `/status` change; your
  MCP auth, settings, history, and projects are left alone, and every switch backs up your
  credentials first.
- **Add accounts without logging out** - a built-in browser sign-in saves a new account straight
  into the store, never touching your current login.
- **Live usage at a glance** - the CLI menu and the GUI show each account's 5-hour and weekly limits.

> Restart Claude Code after switching for the change to take effect.

## Requirements

- Node.js `>= 18`
- [pnpm](https://pnpm.io/) - the repo is a pnpm workspace (don't use `npm`)

## Install

No published package yet, so build from source:

```sh
pnpm install
pnpm build
```

Then link the CLI onto your `PATH`:

```sh
pnpm -C packages/cli link --global
```

## Usage

### CLI

```
claude-token                         interactive menu (↑/↓, enter to switch)
claude-token <name|index>            switch straight to a saved login
claude-token usage                   show 5h + weekly limits for every token
claude-token register <name>         register the current login under a name
claude-token new <name>              browser sign-in to another account, saved under a name
claude-token list                    list saved tokens (* = currently active)
claude-token swap <name|index>       switch the active login
claude-token current                 show the active login
claude-token rename <name|idx> <new> rename a saved token
claude-token remove <name|index>     delete a saved token
```

Aliases: `ls`=`list`, `change`/`use`/`switch`=`swap`, `rm`/`delete`=`remove`, `login`=`new`.

A typical first run:

```sh
claude-token register work     # save the account you're logged into now, as "work"
claude-token new personal      # sign in to a second account, saved as "personal"
claude-token personal          # switch to it, then restart Claude Code
```

### GUI

```sh
pnpm gui          # run the dashboard
pnpm gui:app      # or build a local desktop app
```

The dashboard lists your accounts as cards with live usage bars, marks the active one, and offers
switch, refresh, add, rename, and delete. It shares the same store as the CLI.

## Development

```sh
pnpm build        # build all packages (core, cli, gui)
pnpm typecheck    # type-check without emitting
pnpm test         # build, then run the unit tests
pnpm gui:dev      # GUI against the Vite dev server (renderer hot-reloads)
```

To try things without touching your real Claude Code config, run against a scratch `HOME`:

```sh
HOME=/tmp/ct-scratch CLAUDE_TOKEN_BACKEND=file node packages/cli/dist/bin.js list
```

## Good to know

- **Usage numbers are best-effort.** They come from undocumented endpoints Claude Code itself uses,
  so Anthropic may change or throttle them; when that happens usage shows as `unavailable`.
  Switching accounts never depends on them.
- Saved accounts live in `~/.claude-token/` (with credential backups); a switch only rewrites the
  live login and profile, nothing else.

## License

[MIT](./LICENSE)
