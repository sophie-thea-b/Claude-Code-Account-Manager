#!/usr/bin/env node
// claude-token: switch between Claude Code subscription login tokens.
// Swaps only the subscription login inside Claude Code's credential store
// (.credentials.json on Windows/Linux, the Keychain on macOS), leaving all
// other config (MCP auth, settings, history) untouched.

import { run } from './cli.js';

await run(process.argv.slice(2));
