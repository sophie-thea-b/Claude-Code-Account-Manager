// CLI layer: parse argv, route to a command, and handle errors. The only place
// that prints errors or sets the exit code.

import * as commands from './commands.js';
import { CliError } from './errors.js';
import { BACKUP_DIR } from './config.js';
import { credentialsLocation } from './backend.js';

type Handler = (positionals: string[]) => void;

// Command name (and aliases) -> handler taking positional args.
const ROUTES: Record<string, Handler> = {
  add: (p) => commands.add(p[0]),
  save: (p) => commands.add(p[0]),
  list: () => commands.list(),
  ls: () => commands.list(),
  swap: (p) => commands.swap(p[0]),
  change: (p) => commands.swap(p[0]),
  use: (p) => commands.swap(p[0]),
  switch: (p) => commands.swap(p[0]),
  current: () => commands.current(),
  rename: (p) => commands.renameToken(p[0], p[1]),
  remove: (p) => commands.remove(p[0]),
  rm: (p) => commands.remove(p[0]),
  delete: (p) => commands.remove(p[0]),
};

const HELP = (): string => `claude-token - switch between Claude Code subscription login tokens

usage:
  claude-token add <name>             save/update the current login under a name
  claude-token list                   list saved tokens (* = currently active)
  claude-token swap <name|index>      switch the active login
  claude-token current                show the active login
  claude-token rename <name|idx> <new>  rename a saved token
  claude-token remove <name|index>    delete a saved token

aliases: ls=list, change/use/switch=swap, rm/delete=remove

notes:
  Swaps the subscription login (token) and the cached account profile (email/org)
  so /status reflects the right account. The token lives in
  ${credentialsLocation()};
  the profile lives in Claude Code's .claude.json. Other config is left untouched.
  A backup of the credentials is kept in ${BACKUP_DIR} on each switch.
  Restart Claude Code after switching.`;

export function run(argv: string[]): void {
  const [cmd, ...rest] = argv;
  const positionals = rest.filter((a) => !a.startsWith('-'));

  if (cmd === undefined || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log(HELP());
    return;
  }

  const handler = ROUTES[cmd];
  if (!handler) {
    console.error(`error: unknown command '${cmd}' (run "claude-token help")`);
    process.exitCode = 1;
    return;
  }

  try {
    handler(positionals);
  } catch (err) {
    if (err instanceof CliError) {
      console.error('error: ' + err.message);
      process.exitCode = 1;
      return;
    }
    throw err;
  }
}
