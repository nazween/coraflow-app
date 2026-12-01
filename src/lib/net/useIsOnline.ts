import { useSyncExternalStore } from 'react';

import { getNetMonitor } from './monitor';

/**
 * True while the phone has a connection, false when NetInfo says it has none. The component re-renders on every
 * change. Online is assumed until NetInfo has answered, so a screen never starts out blocked.
 *
 * A pushed `/m/...` screen has no global offline banner: it draws its own and reads this hook.
 */
export function useIsOnline(): boolean {
  const monitor = getNetMonitor();
  return useSyncExternalStore(monitor.subscribe, monitor.isOnline, monitor.isOnline);
}
