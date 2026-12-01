/**
 * The one connection monitor behind `useIsOnline()` and `requireOnline()`.
 *
 * It is the same adapter the outbox and the shell use (`createNetInfoMonitor`): the phone counts as online unless
 * NetInfo says it has no connection at all, and it counts as online until NetInfo has answered once. It starts
 * watching NetInfo on first use and keeps watching for the life of the app, so there is one NetInfo listener for the
 * whole of `src/lib/net`, however many screens ask.
 *
 * Tests replace it with `setNetMonitor(fake)` (see `./testing`) or forget it with `resetNetMonitor()`, so the next
 * use builds a new one on top of whatever NetInfo is at that moment.
 */
import { createNetInfoMonitor, type NetMonitor } from '@/lib/outbox';

let monitor: NetMonitor | null = null;

/** The shared monitor, made on first use. */
export function getNetMonitor(): NetMonitor {
  monitor ??= createNetInfoMonitor();
  return monitor;
}

/** Puts a monitor in (a fake in tests), or null to forget the current one. */
export function setNetMonitor(next: NetMonitor | null): void {
  monitor = next;
}

/** Forgets the current monitor. The next `getNetMonitor()` builds a fresh one from NetInfo. */
export function resetNetMonitor(): void {
  monitor = null;
}
