/**
 * "This app is too old" as the shell knows it. Two things say so:
 *  - the portal answered 426 `upgrade_required` to a call (the API client emits `app:upgrade`), or
 *  - the settings name a minimum version above the installed one.
 *
 * The first is remembered for the rest of the run (there is no way past the update screen except installing a newer
 * build, which restarts the app); the second is judged again whenever the settings are read.
 */
import { useSyncExternalStore } from 'react';

import { env } from '@/env';
import { apiEvents } from '@/lib/api';

import { useSettings } from './useSettings';
import { isBelowMinimum, minimumFor } from './versions';

let flagged = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) listener();
}

/** Records that the server refused this version. */
export function flagUpgradeRequired(): void {
  if (flagged) return;
  flagged = true;
  emit();
}

export function isUpgradeFlagged(): boolean {
  return flagged;
}

/** Starts listening for the API client's `app:upgrade` event. Returns the function that stops it. */
export function watchUpgradeEvents(): () => void {
  return apiEvents.on('app:upgrade', () => flagUpgradeRequired());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * True when the update screen must be shown: a 426 was seen, or the installed version is below the server's
 * minimum for this platform.
 */
export function useUpgradeRequired(): { required: boolean; minimum: string | null } {
  const seen = useSyncExternalStore(subscribe, isUpgradeFlagged, isUpgradeFlagged);
  const { settings } = useSettings();
  const minimum = minimumFor(settings, env.platform);
  return { required: seen || isBelowMinimum(env.appVersion, minimum), minimum };
}

/** For tests. */
export function resetUpgradeForTests(): void {
  flagged = false;
  emit();
}
