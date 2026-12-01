/**
 * The phone's connection, as the shell reads it. One NetInfo monitor serves the outbox, the auth core (parked logouts
 * are sent when the connection returns), the hand-off wait and the offline banner.
 *
 * "Online" means NetInfo does not say "no connection" (see createNetInfoMonitor): it assumes online until it hears
 * otherwise, so a slow NetInfo never stops anything.
 */
import { useSyncExternalStore } from 'react';

import { createNetInfoMonitor, type NetMonitor } from '@/lib/outbox';

let monitor: NetMonitor | null = null;

/** The shared monitor, made on first use. */
export function getNetMonitor(): NetMonitor {
  monitor ??= createNetInfoMonitor();
  return monitor;
}

/** Tests put their own in (or null to forget it). */
export function setNetMonitorForTests(next: NetMonitor | null): void {
  monitor = next;
}

/** True while the phone has a connection. Re-renders on every change. */
export function useIsOnline(): boolean {
  const current = getNetMonitor();
  return useSyncExternalStore(current.subscribe, current.isOnline, current.isOnline);
}

/**
 * Resolves true as soon as the phone is online, at once when it already is, and false after `ms` of waiting.
 * The launch hand-off uses it so that a first start without a connection does not burn its one chance at once.
 */
export function waitForOnline(ms: number, current: NetMonitor = getNetMonitor()): Promise<boolean> {
  if (current.isOnline()) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    let stop: () => void = () => undefined;
    const timer = setTimeout(() => {
      stop();
      resolve(false);
    }, ms);
    stop = current.subscribe((online) => {
      if (!online) return;
      clearTimeout(timer);
      stop();
      resolve(true);
    });
  });
}
