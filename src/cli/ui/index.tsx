// Public entry for the interactive menu. Builds the initial rows from the store
// (before render, so a CliError like "not logged in" surfaces to the CLI), renders
// the Ink app, and resolves to the chosen token name (or null if the user quit).

import { render } from 'ink';
import { listEntries } from '../../core/service.js';
import type { MenuRow } from './types.js';
import { Menu } from './Menu.js';

function buildInitialRows(): MenuRow[] {
  const { entries } = listEntries();
  return entries.map((e) => ({
    name: e.name,
    active: e.active,
    subscription: e.subscription,
    email: e.email,
    loading: true,
    report: null,
    unavailable: false,
    reason: null,
  }));
}

export async function runMenu(): Promise<string | null> {
  const initial = buildInitialRows();
  let selected: string | null = null;
  const app = render(
    <Menu
      initial={initial}
      onSelect={(name) => {
        selected = name;
      }}
    />,
  );
  await app.waitUntilExit();
  return selected;
}
