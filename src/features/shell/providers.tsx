/**
 * The root providers of the app, in the order the task file names:
 *
 *   GestureHandlerRootView
 *     ThemeProvider            (the brand fonts load here; the splash screen is held until they have and the gate is set)
 *       QueryProvider          (the cache and its persistence rules, following the signed-in person)
 *         AuthProvider         (boots the session; mounts CapsProvider from me.capabilities)
 *           SheetHost
 *             ToastHost
 *               ShellEffects   (outbox, push, realtime, settings, wipe hooks: renders nothing)
 *               BootGateProvider
 *                 the navigator
 *
 * `src/app/_layout.tsx` is two lines on top of this file.
 */
import React, { useEffect, useMemo, useState, type ReactNode } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import type { QueryClient } from '@tanstack/react-query';

import { AuthProvider, getSession, isSharedDevice, useSessionStore, type AuthConfig } from '@/lib/auth';
import { CapsProvider } from '@/lib/modules';
import { getRegistry } from '@/lib/modules/installed';
import type { Db } from '@/lib/outbox';
import { getOutbox } from '@/lib/outbox';
import { resetPushToken, unregisterForPush } from '@/lib/push';
import { QueryProvider, createPersister, createQueryClient } from '@/lib/query';
import { SheetHost } from '@/ui/overlays/SheetHost';
import { ToastHost } from '@/ui/overlays/ToastHost';
import { ThemeProvider, loadFonts } from '@/ui/theme';

import { BootGateProvider } from './NavigationGate';
import { ShellEffects } from './ShellEffects';
import { getNetMonitor } from './network';
import { markFontsReady } from './splash';
import { useSettings } from './useSettings';
import { configureShell } from './wiring';

export interface AppProvidersProps {
  children: ReactNode;
  /** A query client of the caller's own. Tests and the integration harness pass one; the app makes it. */
  client?: QueryClient;
  /** Where the outbox keeps its entries. Defaults to SQLite; tests pass an in-memory database. */
  outboxDb?: Db;
}

/** Loads the brand fonts once and tells the splash screen. A font that fails to load leaves the system font in its place. */
function FontLoader() {
  useEffect(() => {
    void loadFonts().then(markFontsReady, markFontsReady);
  }, []);
  return null;
}

interface SessionQueryProviderProps {
  client: QueryClient;
  children: ReactNode;
}

/**
 * QueryProvider under the session. Reading the signed-in person and the shared-device flag here re-renders it when
 * either changes, which is what moves its buster (`<version>:<user>`) and makes it restore or drop the saved cache without
 * mounting the app again. Nothing is read from or written to disk while nobody is signed in or the phone is shared.
 * Clearing the cache itself is the wipe hook of ShellEffects, so every sign-out, 401 and "End shift" empties it.
 */
function SessionQueryProvider({ client, children }: SessionQueryProviderProps) {
  useSessionStore((state) => state.userId);
  useSessionStore((state) => state.shared);

  const persistence = useMemo(
    () =>
      createPersister({
        getUserId: () => getSession().userId,
        isSharedDevice: () => isSharedDevice(),
        noPersistModules: getRegistry().noPersistModules(),
      }),
    [],
  );

  return (
    <QueryProvider client={client} persistence={persistence}>
      {children}
    </QueryProvider>
  );
}

/** What the auth core cannot import: the push cleanup, the connection, the outbox count and the idle limit of a shared phone. */
function useAuthConfig(): Partial<AuthConfig> {
  const { settings } = useSettings();
  const idleHours = settings?.shared_idle_hours ?? null;
  return useMemo(() => {
    const monitor = getNetMonitor();
    return {
      resetPushToken: () => resetPushToken(),
      unregisterPush: ({ token }) => unregisterForPush({ bearer: token }),
      isOnline: monitor.isOnline,
      subscribeOnline: monitor.subscribe,
      pendingOutboxCount: async () => (await getOutbox()?.pendingCount()) ?? 0,
      sharedIdleHours: idleHours,
    };
  }, [idleHours]);
}

export function AppProviders({ children, client: given, outboxDb }: AppProvidersProps) {
  // Before the first child renders: the first API call of the boot needs the client configured.
  useState(() => {
    configureShell();
    return true;
  });
  const [client] = useState(() => given ?? createQueryClient());
  const authConfig = useAuthConfig();

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <FontLoader />
        <SessionQueryProvider client={client}>
          <AuthProvider CapsProvider={CapsProvider} config={authConfig}>
            <SheetHost>
              <ToastHost>
                <ShellEffects client={client} outboxDb={outboxDb} />
                <BootGateProvider>{children}</BootGateProvider>
              </ToastHost>
            </SheetHost>
          </AuthProvider>
        </SessionQueryProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
