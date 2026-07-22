// Shown when the live Claude login matches no saved token. Lets the user name
// and register the current login without a browser sign-in.

import { useState } from 'react';
import type { CurrentResult } from '../lib/types';
import { subscriptionLabel } from '../lib/format';

export function RegisterBanner({
  current,
  onRegister,
}: {
  current: CurrentResult;
  onRegister: (name: string) => void;
}) {
  const [name, setName] = useState('');
  const trimmed = name.trim();

  return (
    <div className="banner register">
      <span className="register-text">
        The current Claude Code login ({subscriptionLabel(current.liveSubscription)}) isn't
        registered.
      </span>
      <form
        className="register-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (trimmed) onRegister(trimmed);
        }}
      >
        <input
          className="register-input"
          value={name}
          autoFocus
          placeholder="name this login"
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" disabled={!trimmed}>
          Register
        </button>
      </form>
    </div>
  );
}
