import { useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import { useRouter } from 'expo-router';
import type { QueryClient } from '@tanstack/react-query';

import { replayPendingLogouts, refreshMe, useSessionStatus, useSessionStore } from '@/lib/auth';
import { getRegistry } from '@/lib/modules/installed';
import { getOutbox, setOutbox, type Db, type Outbox } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { installPushHandlers, registerForPush } from '@/lib/push';

import { getNetMonitor } from './network';
import { watchUpgradeEvents } from './upgrade';
import { refreshSettings, useSettings } from './useSettings';
import {
  createPulseFetcher,
  createRealtimeController,
  createShellOutbox,
  handleNotices,
  openLinkInput,
  refreshSettingsQuietly,
  registerShellWipeHooks,
  type LinkRouter,
} from './wiring';

export interface ShellEffectsProps {
  client: QueryClient;
  /** Where the outbox keeps its entries. Defaults to SQLite; tests pass an in-memory one. */
  outboxDb?: Db;
}

/**
 * The shell's side effects, in one place (it renders nothing). Mount it once, inside AuthProvider:
 *
 *  - start-up: the outbox (opened and started), the wipe hooks, the push handlers, the `app:upgrade` listener, the first
 *    read of the settings, parked logouts;
 *  - every return to the foreground: settings (a copy under 5 minutes old is reused), the outbox, parked logouts and the
 *    push registration; and when the connection returns: settings and parked logouts;
 *  - a signed-in person: the outbox resumes for them and push registers;
 *  - the realtime manager follows the session and the settings (see createRealtimeController); each pulse answer also makes
 *    the Inbox counts stale (see createPulseFetcher).
 *
 * Its effects run before AuthProvider's own (children first), so everything above is in place when the session boots.
 */
export function ShellEffects({ client, outboxDb }: ShellEffectsProps) {
  const router = useRouter() as unknown as LinkRouter;
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  const status = useSessionStatus();
  const userId = useSessionStore((state) => state.userId);
  const { settings } = useSettings();
  const outboxRef = useRef<Outbox | null>(null);

  const controller = useMemo(
    () =>
      createRealtimeController({
        // Every pulse answer also makes the Inbox counts stale (the counts have no notice of their own before Wave B).
        fetchPulse: createPulseFetcher(client),
        onNotices: (notices) =>
          handleNotices(notices, {
            client,
            noticeKeys: (notice) => getRegistry().noticeKeys(notice),
            refreshMe: () => refreshMe(),
            refreshSettings: (options) => refreshSettings(options),
          }),
      }),
    [client],
  );

  useEffect(() => {
    const outbox = createShellOutbox({ db: outboxDb });
    outboxRef.current = outbox;
    setOutbox(outbox);
    void outbox.start().catch(() => undefined);

    const stopWipeHooks = registerShellWipeHooks({ client, getOutbox: () => outboxRef.current });
    const stopUpgrade = watchUpgradeEvents();
    const push = installPushHandlers({
      onOpen: (data) => {
        openLinkInput(data, { router: routerRef.current });
      },
      // A push that arrives while the app is open: what the notification module shows is stale now.
      onForeground: () => {
        const keys = getRegistry().noticeKeys({ module: 'notification', entity: '*', id: null, action: 'received', version: 0 });
        void invalidateForNotice(client, keys);
      },
    });

    refreshSettingsQuietly();
    void replayPendingLogouts();

    const stopNetwork = getNetMonitor().subscribe((online) => {
      if (!online) return;
      refreshSettingsQuietly();
      void replayPendingLogouts();
    });

    const stopAppState = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      refreshSettingsQuietly();
      void outboxRef.current?.flush();
      void replayPendingLogouts();
      const current = useSessionStore.getState();
      // After the first registration, a return to the foreground never shows the permission prompt again.
      if (current.status === 'signedIn' && current.userId !== null) void registerForPush({ userId: current.userId, askPermission: false });
    });

    return () => {
      stopAppState.remove();
      stopNetwork();
      push.remove();
      stopUpgrade();
      stopWipeHooks();
      controller.stop();
      outbox.stop();
      if (getOutbox() === outbox) setOutbox(null);
      outboxRef.current = null;
    };
  }, [client, outboxDb, controller]);

  useEffect(() => {
    if (status !== 'signedIn' || userId === null) return;
    void outboxRef.current?.resume(String(userId)).catch(() => undefined);
    void registerForPush({ userId });
  }, [status, userId]);

  useEffect(() => {
    controller.sync({ active: status === 'signedIn' || status === 'locked', userId, settings });
  }, [controller, status, userId, settings]);

  return null;
}
