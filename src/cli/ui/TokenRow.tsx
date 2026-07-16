// One token in the menu: name + account line, then its 5h/weekly usage bits.
// Invalid tokens stay red even when focused so the error state survives highlight.

import { Box, Text } from 'ink';
import type { MenuRow } from './types.js';
import { UsageBit } from './UsageBit.js';

export function TokenRow({
  row,
  focused,
  now,
  nameWidth,
  subWidth,
}: {
  row: MenuRow;
  focused: boolean;
  now: number;
  nameWidth: number;
  subWidth: number;
}) {
  const pointer = focused ? '❯' : ' ';
  const marker = row.active ? '●' : ' ';
  const nameColor = row.unavailable ? 'red' : focused ? 'cyan' : undefined;
  const sub = (row.subscription ?? 'unknown').padEnd(subWidth);
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Box>
        <Text color={nameColor} bold={row.active || focused}>
          {pointer} {marker} {row.name.padEnd(nameWidth)}
        </Text>
        <Text dimColor>
          {'  '}
          {sub} · {row.email ?? 'no profile'}
        </Text>
        {row.unavailable ? <Text color="red">{'  '}⚠</Text> : null}
      </Box>
      <Box flexDirection="column" marginLeft={4}>
        {row.loading ? (
          <Text dimColor>loading usage…</Text>
        ) : row.report ? (
          <>
            <UsageBit label="5-hour limit" window={row.report.fiveHour} color="cyan" now={now} />
            <UsageBit label="Weekly limit" window={row.report.sevenDay} color="magenta" now={now} />
          </>
        ) : (
          <Text color="red">unavailable{row.reason ? ` — ${row.reason}` : ''}</Text>
        )}
      </Box>
    </Box>
  );
}
