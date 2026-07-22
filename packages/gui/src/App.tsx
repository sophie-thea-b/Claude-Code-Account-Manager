// Dashboard root. Owns all state and orchestration: a two-stage load (instant
// token list, then usage fills the bars), Switch/Refresh handlers, and a clock
// tick that re-renders the live countdowns without any network call.

import { useCallback, useEffect, useState } from 'react';
import type { CurrentResult, EntryRow, UsageEntryResult } from './lib/types';
import { api } from './lib/api';
import { Header } from './components/Header';
import { TokenCard } from './components/TokenCard';
import { AddAccountModal } from './components/AddAccountModal';
import { RegisterBanner } from './components/RegisterBanner';

const TICK_MS = 30_000;

export function App() {
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [current, setCurrent] = useState<CurrentResult | null>(null);
  const [usage, setUsage] = useState<Map<string, UsageEntryResult>>(new Map());
  const [lastFetchedAt, setLastFetchedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const [switching, setSwitching] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Tick the clock so countdowns and "updated ago" advance; no network here.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, []);

  const loadBase = useCallback(async () => {
    const [list, cur] = await Promise.all([api.listTokens(), api.current()]);
    setEntries(list.entries);
    setCurrent(cur);
  }, []);

  const loadUsage = useCallback(async (force: boolean) => {
    const results = force ? await api.refreshUsage() : await api.usageAll();
    setUsage(new Map(results.map((r) => [r.name, r])));
    const stamps = results
      .map((r) => r.report?.fetchedAt)
      .filter((x): x is number => typeof x === 'number');
    setLastFetchedAt(stamps.length ? Math.max(...stamps) : Date.now());
  }, []);

  const init = useCallback(async () => {
    setError('');
    try {
      await loadBase();
      await loadUsage(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [loadBase, loadUsage]);

  useEffect(() => {
    void init();
  }, [init]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    setError('');
    try {
      await loadBase();
      await loadUsage(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }, [loadBase, loadUsage]);

  const onSwitch = useCallback(
    async (name: string) => {
      setSwitching(name);
      setNotice('');
      setError('');
      try {
        const r = await api.swap(name);
        const parts = r.alreadyActive
          ? [`Already on ${r.name}.`]
          : [`Switched to ${r.name}. Restart Claude Code for the change to take effect.`];
        if (!r.hadProfile) {
          parts.push('No saved profile — the /status email may be stale until you re-add it.');
        }
        if (r.outgoingUnsaved) parts.push('The previous login was unsaved; a backup was kept.');
        setNotice(parts.join(' '));
        await loadBase();
        await loadUsage(false);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setSwitching(null);
      }
    },
    [loadBase, loadUsage],
  );

  const onRemove = useCallback(
    async (name: string) => {
      setNotice('');
      setError('');
      try {
        await api.remove(name);
        setUsage((m) => {
          const next = new Map(m);
          next.delete(name);
          return next;
        });
        setNotice(`Deleted '${name}'. The account itself stays signed in.`);
        await loadBase();
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [loadBase],
  );

  const onRename = useCallback(
    async (name: string, newName: string) => {
      setNotice('');
      setError('');
      try {
        const r = await api.rename(name, newName);
        // Re-key the usage cache so bars survive the rename without a refetch.
        setUsage((m) => {
          const next = new Map(m);
          const u = next.get(name);
          if (u) {
            next.delete(name);
            next.set(r.newName, { ...u, name: r.newName });
          }
          return next;
        });
        await loadBase();
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [loadBase],
  );

  const onAdded = useCallback(
    async (message: string) => {
      setAdding(false);
      setNotice(message);
      setError('');
      try {
        await loadBase();
        await loadUsage(false);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [loadBase, loadUsage],
  );

  const onRegister = useCallback(
    async (name: string) => {
      setNotice('');
      setError('');
      try {
        const r = await api.register(name);
        setNotice(
          r.alreadyRegistered
            ? `This login is already registered as '${r.name}'.`
            : `Registered '${r.name}'.`,
        );
        await loadBase();
        await loadUsage(false);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [loadBase, loadUsage],
  );

  return (
    <div className="app">
      <Header
        current={current}
        lastFetchedAt={lastFetchedAt}
        now={now}
        refreshing={refreshing}
        onRefresh={onRefresh}
        onAdd={() => {
          setNotice('');
          setError('');
          setAdding(true);
        }}
      />
      {adding ? <AddAccountModal onClose={() => setAdding(false)} onAdded={onAdded} /> : null}
      {current?.loggedIn && !current.saved ? (
        <RegisterBanner current={current} onRegister={onRegister} />
      ) : null}
      {error ? <div className="banner error">{error}</div> : null}
      {notice ? <div className="banner notice">{notice}</div> : null}
      {entries.length === 0 ? (
        <div className="empty muted">
          No saved tokens. Use <strong>Add account</strong>, or register the current login with{' '}
          <code>claude-token register &lt;name&gt;</code>.
        </div>
      ) : (
        <div className="cards">
          {entries.map((entry) => (
            <TokenCard
              key={entry.name}
              entry={entry}
              usage={usage.get(entry.name)}
              now={now}
              switching={switching === entry.name}
              onSwitch={onSwitch}
              onRename={onRename}
              onRemove={onRemove}
            />
          ))}
        </div>
      )}
    </div>
  );
}
