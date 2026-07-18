// CLI layer: parse argv, route to a command, and handle errors. The only place
// that prints errors or sets the exit code.

import * as commands from './commands.js';
import { CliError, BACKUP_DIR, credentialsLocation } from '@claude-token/core';

type Handler = (positionals: string[]) => void | Promise<void>;

// Command name (and aliases) -> handler taking positional args.
const ROUTES: Record<string, Handler> = {
  add: (p) => commands.add(p[0]),
  save: (p) => commands.add(p[0]),
  new: (p) => commands.newLogin(p[0]),
  login: (p) => commands.newLogin(p[0]),
  list: () => commands.list(),
  ls: () => commands.list(),
  swap: (p) => commands.swap(p[0]),
  change: (p) => commands.swap(p[0]),
  use: (p) => commands.swap(p[0]),
  switch: (p) => commands.swap(p[0]),
  usage: () => commands.usage(),
  current: () => commands.current(),
  rename: (p) => commands.renameToken(p[0], p[1]),
  remove: (p) => commands.remove(p[0]),
  rm: (p) => commands.remove(p[0]),
  delete: (p) => commands.remove(p[0]),
};

const HELP = (): string => `claude-token - switch between Claude Code subscription login tokens

usage:
  claude-token                        interactive menu (↑/↓, enter to switch)
  claude-token <name|index>           switch straight to a saved login
  claude-token usage                  show 5h + weekly limits for every token
  claude-token add <name>             save/update the current login under a name
  claude-token new <name>             sign in to another account in the browser and save it
  claude-token list                   list saved tokens (* = currently active)
  claude-token swap <name|index>      switch the active login
  claude-token current                show the active login
  claude-token rename <name|idx> <new>  rename a saved token
  claude-token remove <name|index>    delete a saved token

aliases: ls=list, change/use/switch=swap, rm/delete=remove, login=new

notes:
  Swaps the subscription login (token) and the cached account profile (email/org)
  so /status reflects the right account. The token lives in
  ${credentialsLocation()};
  the profile lives in Claude Code's .claude.json. Other config is left untouched.
  A backup of the credentials is kept in ${BACKUP_DIR} on each switch.
  Restart Claude Code after switching.`;

// Bare `claude-token`: interactive menu in a real terminal, else a plain listing
// (so piping/CI never tries to open a TUI it can't drive).
async function runDefault(): Promise<void> {
  if (process.stdin.isTTY && process.stdout.isTTY) {
    const { runMenu } = await import('./ui/index.js');
    const name = await runMenu();
    if (name) commands.swap(name);
  } else {
    commands.list();
    console.log('\n(run in a terminal for the interactive menu, or "claude-token usage" for limits)');
  }
}

export async function run(argv: string[]): Promise<void> {
  const [cmd, ...rest] = argv;
  const positionals = rest.filter((a) => !a.startsWith('-'));

  try {
    if (cmd === undefined) {
      await runDefault();
      return;
    }
    if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
      console.log(HELP());
      return;
    }
    const handler = ROUTES[cmd];
    if (handler) {
      await handler(positionals);
      return;
    }
    // Unknown command: treat the first token as a swap target (name or index),
    // so `claude-token work` and `claude-token 2` switch directly.
    commands.swap(cmd);
  } catch (err) {
    if (err instanceof CliError) {
      console.error('error: ' + err.message);
      process.exitCode = 1;
      return;
    }
    throw err;
  }
}
