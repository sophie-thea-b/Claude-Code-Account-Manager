// Declares the preload bridge on the window. The channels return the core's
// display-safe result types (no tokens); see gui/preload.cjs and gui/main.js.

import type {
  ListResult,
  CurrentResult,
  UsageEntryResult,
  SwapResult,
  RegisterResult,
  RemoveResult,
  RenameResult,
  LoginResult,
} from './lib/types';

export interface ClaudeTokenApi {
  listTokens(): Promise<ListResult>;
  current(): Promise<CurrentResult>;
  usageAll(): Promise<UsageEntryResult[]>;
  refreshUsage(): Promise<UsageEntryResult[]>;
  swap(ref: string): Promise<SwapResult>;
  register(name: string): Promise<RegisterResult>;
  remove(ref: string): Promise<RemoveResult>;
  rename(ref: string, newName: string): Promise<RenameResult>;
  loginBegin(): Promise<Record<string, never>>;
  loginComplete(name: string, code: string): Promise<LoginResult>;
}

declare global {
  interface Window {
    claudeToken: ClaudeTokenApi;
  }
}
