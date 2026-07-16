// The interactive menu container: owns selection + type-to-filter + key handling,
// pulls token/usage data from useTokenUsage, and lays out the rows. Keys:
// ↑/↓ move · Enter switch · type to filter · ctrl+r refresh · esc quit.

import { Box, Text, useApp, useInput } from 'ink';
import { useState } from 'react';
import type { MenuRow } from './types.js';
import { TokenRow } from './TokenRow.js';
import { useTokenUsage } from './hooks/useTokenUsage.js';
import { useNow } from './hooks/useNow.js';
import { matchesQuery } from '../format.js';

export function Menu({
  initial,
  onSelect,
}: {
  initial: MenuRow[];
  onSelect: (name: string | null) => void;
}) {
  const { exit } = useApp();
  const { rows, status, refresh } = useTokenUsage(initial);
  const now = useNow();
  const [selected, setSelected] = useState(0);
  const [query, setQuery] = useState('');

  const visible = rows.filter((r) => matchesQuery(r.name, query));
  const sel = Math.max(0, Math.min(selected, visible.length - 1));

  // Column widths from the full set so the name/subscription columns stay put
  // while filtering, keeping the sub · email line aligned across rows.
  const nameWidth = rows.reduce((w, r) => Math.max(w, r.name.length), 0);
  const subWidth = rows.reduce((w, r) => Math.max(w, (r.subscription ?? 'unknown').length), 0);

  useInput((input, key) => {
    if (key.upArrow) {
      setSelected((s) => Math.max(0, s - 1));
    } else if (key.downArrow) {
      setSelected((s) => Math.min(visible.length - 1, s + 1));
    } else if (key.return) {
      const row = visible[sel];
      if (row) {
        onSelect(row.name);
        exit();
      }
    } else if (key.ctrl && input === 'r') {
      refresh();
    } else if (key.escape) {
      if (query) {
        setQuery('');
        setSelected(0);
      } else {
        onSelect(null);
        exit();
      }
    } else if (key.backspace || key.delete) {
      setQuery((q) => q.slice(0, -1));
      setSelected(0);
    } else if (input && !key.ctrl && !key.meta) {
      setQuery((q) => q + input);
      setSelected(0);
    }
  });

  const current = rows.find((r) => r.active);
  return (
    <Box flexDirection="column">
      <Box marginBottom={1}>
        <Text bold>claude-token</Text>
        <Text dimColor>
          {'  '}current: {current ? current.name : '(none saved)'}
          {status ? `  ·  ${status}` : ''}
        </Text>
      </Box>
      {query ? (
        <Box marginBottom={1}>
          <Text dimColor>filter: </Text>
          <Text>{query}</Text>
        </Box>
      ) : null}
      {visible.length === 0 ? (
        <Text dimColor>{rows.length === 0 ? 'no saved tokens' : 'no matches'}</Text>
      ) : (
        visible.map((row, i) => (
          <TokenRow
            key={row.name}
            row={row}
            focused={i === sel}
            now={now}
            nameWidth={nameWidth}
            subWidth={subWidth}
          />
        ))
      )}
      <Box marginTop={1}>
        <Text dimColor>↑/↓ move · enter switch · type to filter · ctrl+r refresh · esc quit</Text>
      </Box>
    </Box>
  );
}
