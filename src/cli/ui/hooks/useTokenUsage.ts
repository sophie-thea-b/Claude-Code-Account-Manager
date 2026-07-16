// Owns the menu's token rows and their usage: fetches on mount, exposes a manual
// refresh (cache-bypassing), and a short status line. Keeps all the async/usage
// state out of the Menu component.

import { useEffect, useState } from 'react';
import { usageForAll } from '../../../core/service.js';
import type { MenuRow } from '../types.js';

export interface TokenUsage {
  rows: MenuRow[];
  status: string;
  refresh: () => void;
}

export function useTokenUsage(initial: MenuRow[]): TokenUsage {
  const [rows, setRows] = useState<MenuRow[]>(initial);
  const [status, setStatus] = useState('loading usage…');

  async function load(force: boolean): Promise<void> {
    setStatus(force ? 'refreshing…' : 'loading usage…');
    setRows((rs) => rs.map((r) => ({ ...r, loading: true })));
    try {
      const results = await usageForAll({ refreshIfExpired: true, force });
      const byName = new Map(results.map((r) => [r.name, r]));
      setRows((rs) =>
        rs.map((r) => {
          const u = byName.get(r.name);
          if (!u) return { ...r, loading: false };
          return {
            ...r,
            loading: false,
            active: u.active,
            subscription: u.subscription,
            email: u.email,
            report: u.report,
            unavailable: u.unavailable,
            reason: u.reason,
          };
        }),
      );
      setStatus('');
    } catch {
      setRows((rs) => rs.map((r) => ({ ...r, loading: false })));
      setStatus('failed to load usage');
    }
  }

  useEffect(() => {
    void load(false);
  }, []);

  return { rows, status, refresh: () => void load(true) };
}
