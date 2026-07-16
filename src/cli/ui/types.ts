// Shared row model for the interactive menu: a token plus its (lazily loaded)
// usage. Built from the store, then filled in from the usage service.

import type { UsageEntryResult } from '../../core/service.js';

export interface MenuRow {
  name: string;
  active: boolean;
  subscription: string | null;
  email: string | null;
  loading: boolean;
  report: UsageEntryResult['report'];
  unavailable: boolean;
  reason: string | null;
}
