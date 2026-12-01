import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useOutbox } from '@/lib/outbox';
import { OfflineBanner, type ConnectionStatus } from '@/ui/feedback/OfflineBanner';

import { useIsOnline } from './network';

/** "Back online. Everything has been sent." stays this long. */
export const SYNCED_SHOWN_MS = 2500;

/** The state the banner shows: offline wins; online with changes waiting is "syncing"; the moment the last one goes is "synced". */
export function connectionStatus(input: { online: boolean; pending: number; justSynced: boolean }): ConnectionStatus {
  if (!input.online) return 'offline';
  if (input.pending > 0) return 'syncing';
  return input.justSynced ? 'synced' : 'online';
}

/**
 * The one global banner for the connection and the outbox (plan section 10, improvement 6): "Offline · 2 changes waiting",
 * "Sending 2 changes", "Back online" for a moment, and nothing at all while all is well. It floats under the status bar
 * on every tab, over the screen's own title bar, and lets touches through everywhere but on the banner.
 */
export function ConnectionBanner() {
  const online = useIsOnline();
  const { pending } = useOutbox();
  const insets = useSafeAreaInsets();
  const [justSynced, setJustSynced] = useState(false);
  const before = useRef(pending);

  useEffect(() => {
    const had = before.current;
    before.current = pending;
    if (had > 0 && pending === 0 && online) {
      setJustSynced(true);
      const timer = setTimeout(() => setJustSynced(false), SYNCED_SHOWN_MS);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [pending, online]);

  const status = connectionStatus({ online, pending, justSynced });
  if (status === 'online') return null;

  return (
    <View pointerEvents="box-none" testID="connection-banner" style={[styles.wrap, { top: insets.top + 6 }]}>
      <OfflineBanner status={status} pendingCount={pending} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, zIndex: 40 },
});
