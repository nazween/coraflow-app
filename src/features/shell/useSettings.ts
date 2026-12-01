/**
 * The app settings of the portal (GET /settings/app): the version gate, the web-mode switch, the realtime switches and
 * the idle limit of a shared phone. They are public (no token) and the same for every person on the phone, so they
 * live in memory here and are not wiped at sign-out.
 *
 * Read at launch and on each return to the foreground, but a copy younger than 5 minutes is reused (plan section 9:
 * "Settings are fetched at launch and on each foreground (cached 5 min)"). A change notice for the `settings` module
 * forces a fresh read. A failed read keeps what was known; with nothing known the shell runs on defaults (native mode,
 * no version gate) until a later read works.
 */
import { useSyncExternalStore } from 'react';

import { getAppSettings, type AppSettings } from '@/lib/auth';

/** How long a good answer is reused. */
export const SETTINGS_TTL_MS = 5 * 60 * 1000;

export type SettingsStatus = 'idle' | 'loading' | 'ready' | 'failed';

export interface SettingsState {
  settings: AppSettings | null;
  status: SettingsStatus;
  /** When the settings were read (epoch milliseconds), or null. */
  fetchedAt: number | null;
  /** True once a read has ended, in either way. The boot gate waits for it (with a time limit). */
  settled: boolean;
}

const INITIAL: SettingsState = { settings: null, status: 'idle', fetchedAt: null, settled: false };

let state: SettingsState = INITIAL;
const listeners = new Set<() => void>();
let pending: Promise<AppSettings | null> | null = null;

function setState(next: SettingsState): void {
  state = next;
  for (const listener of [...listeners]) listener();
}

export function getSettingsState(): SettingsState {
  return state;
}

/** The settings as last read, or null. */
export function getSettings(): AppSettings | null {
  return state.settings;
}

export function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export interface RefreshOptions {
  /** Ignore the 5-minute copy. */
  force?: boolean;
  /** Test seams. */
  fetcher?: () => Promise<AppSettings>;
  now?: () => number;
}

/**
 * Reads the settings unless a copy younger than 5 minutes exists (`force` reads anyway). Calls made while a read is
 * under way share it. Never rejects: a failed read answers what was known before (null when nothing was).
 */
export function refreshSettings(options: RefreshOptions = {}): Promise<AppSettings | null> {
  const now = options.now ?? Date.now;
  const fresh = state.settings !== null && state.fetchedAt !== null && now() - state.fetchedAt < SETTINGS_TTL_MS;
  if (!options.force && fresh) return Promise.resolve(state.settings);
  if (pending) return pending;

  setState({ ...state, status: state.settings ? state.status : 'loading' });
  const read = options.fetcher ?? getAppSettings;
  pending = read()
    .then(
      (settings): AppSettings | null => {
        setState({ settings, status: 'ready', fetchedAt: now(), settled: true });
        return settings;
      },
      (): AppSettings | null => {
        setState({ ...state, status: state.settings ? 'ready' : 'failed', settled: true });
        return state.settings;
      },
    )
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** The settings and where the read stands. Re-renders on every change. */
export function useSettings(): SettingsState {
  return useSyncExternalStore(subscribeSettings, getSettingsState, getSettingsState);
}

/** For tests: forgets everything. */
export function resetSettingsForTests(): void {
  pending = null;
  setState(INITIAL);
}
