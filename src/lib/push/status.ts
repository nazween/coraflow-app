import { useSyncExternalStore } from 'react';

import type { PushStatus } from './types';

/** The one place that knows where push stands on this phone (see PushStatus). */

let current: PushStatus = 'unknown';
const listeners = new Set<() => void>();

export function getPushStatus(): PushStatus {
  return current;
}

/** Calls `listener` whenever the status changes. Returns the function that stops it. */
export function subscribePushStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setPushStatus(next: PushStatus): void {
  if (next === current) return;
  current = next;
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // A broken listener must not stop the others.
    }
  }
}

/** React hook: the current status, re-rendered on every change. */
export function usePushStatus(): PushStatus {
  return useSyncExternalStore(subscribePushStatus, getPushStatus, getPushStatus);
}
