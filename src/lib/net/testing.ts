/**
 * A connection monitor a test controls. Put it in with `setNetMonitor(net.monitor)` before the component renders,
 * then `net.set(false)` is "the phone lost its connection". Tests only: nothing in the app imports this file.
 */
import type { NetMonitor } from '@/lib/outbox';

export interface FakeNetMonitor {
  readonly monitor: NetMonitor;
  isOnline(): boolean;
  /** Changes the state and tells every listener, once per real change. */
  set(online: boolean): void;
  /** How many listeners are subscribed right now (a component that unmounted must have left). */
  listenerCount(): number;
}

export function createFakeNetMonitor(initiallyOnline = true): FakeNetMonitor {
  let online = initiallyOnline;
  const listeners = new Set<(online: boolean) => void>();
  return {
    monitor: {
      isOnline: () => online,
      subscribe(listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    isOnline: () => online,
    set(next) {
      if (next === online) return;
      online = next;
      for (const listener of [...listeners]) listener(next);
    },
    listenerCount: () => listeners.size,
  };
}
