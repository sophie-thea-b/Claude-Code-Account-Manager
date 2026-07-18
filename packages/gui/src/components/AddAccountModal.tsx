// Add-account modal: the browser sign-in flow. The main process opens the
// sign-in page and holds the PKCE session; the renderer only collects the
// pasted approval code and a name. The current live login is never affected.

import { useEffect, useState } from 'react';
import { api } from '../lib/api';

export function AddAccountModal({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded: (message: string) => void;
}) {
  const [begun, setBegun] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const begin = async () => {
    setError('');
    try {
      await api.loginBegin();
      setBegun(true);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api.loginComplete(name.trim(), code);
      onAdded(
        r.alreadySavedAs
          ? `This account was already saved as '${r.name}'; updated it.`
          : `Saved '${r.name}'${r.email ? ` (${r.email})` : ''}.`,
      );
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Add account</h2>
        <p className="muted">
          Sign in to another Claude account in your browser. The current login is not affected.
        </p>
        {begun ? (
          <>
            <p className="muted">
              A sign-in page opened in your browser. Approve it, copy the code it shows, and paste
              it below.
            </p>
            <label className="field">
              Code
              <input
                value={code}
                autoFocus
                onChange={(e) => setCode(e.target.value)}
                placeholder="paste the code from the browser"
              />
            </label>
            <label className="field">
              Save as
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. work" />
            </label>
          </>
        ) : null}
        {error ? <div className="banner error">{error}</div> : null}
        <div className="modal-actions">
          {begun ? (
            <button className="ghost" onClick={begin}>
              Reopen page
            </button>
          ) : null}
          <button className="ghost" onClick={onClose}>
            Cancel
          </button>
          {begun ? (
            <button disabled={busy || !name.trim() || !code.trim()} onClick={submit}>
              {busy ? 'Saving…' : 'Save account'}
            </button>
          ) : (
            <button onClick={begin}>Open sign-in page</button>
          )}
        </div>
      </div>
    </div>
  );
}
