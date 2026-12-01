import NetInfo from '@react-native-community/netinfo';

/** The part of a NetInfo state the outbox reads. */
export interface NetState {
  isConnected: boolean | null;
  isInternetReachable?: boolean | null;
}

/** The part of the NetInfo module the outbox uses. */
export interface NetInfoLike {
  fetch(): Promise<NetState>;
  addEventListener(listener: (state: NetState) => void): () => void;
}

export interface NetMonitor {
  /** Matches `OutboxOptions.isOnline`. */
  isOnline(): boolean;
  /** Matches `OutboxOptions.subscribeOnline`. The listener hears every change from online to offline and back. */
  subscribe(listener: (online: boolean) => void): () => void;
}

/**
 * The phone counts as online unless NetInfo says it has no connection at all. The "internet reachable" flag is
 * ignored on purpose: it is measured against a third-party address that a resort or captive network may block
 * while the portal is still reachable, and a failed send backs off by itself anyway.
 */
export function isOnlineState(state: NetState): boolean {
  return state.isConnected !== false;
}

/**
 * Adapts NetInfo for the outbox. It assumes "online" until the first reading, so a slow or failing NetInfo never
 * stops the queue. It starts watching on first use and keeps watching for the life of the app.
 */
export function createNetInfoMonitor(netInfo: NetInfoLike = NetInfo as unknown as NetInfoLike): NetMonitor {
  let online = true;
  let watching = false;
  const listeners = new Set<(online: boolean) => void>();

  const apply = (state: NetState) => {
    const next = isOnlineState(state);
    if (next === online) return;
    online = next;
    for (const listener of [...listeners]) listener(next);
  };

  const watch = () => {
    if (watching) return;
    watching = true;
    netInfo.addEventListener(apply);
    netInfo.fetch().then(apply, () => undefined);
  };

  return {
    isOnline() {
      watch();
      return online;
    },
    subscribe(listener) {
      watch();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
