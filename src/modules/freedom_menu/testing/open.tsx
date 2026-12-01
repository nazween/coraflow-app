/**
 * Opens the Freedom Menu screen through the test harness against the stand-in portal. Tests only.
 *
 * `offline: true` is a cold start without a connection: the person is signed in (their permissions are known, as they are on a
 * real phone, which keeps them from the last time it was online) and the screen is opened while the phone has no connection. The
 * harness's own `offline` option cannot do that, because a person who signs in offline never gets to read their permissions.
 */
import React, { useSyncExternalStore, type ReactNode } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { act } from '@testing-library/react-native';

import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { FreedomMenuScreen } from '../screens/FreedomMenuScreen';
import { CAPS, installMenuRoute } from './portal';

export interface OpenOptions {
  /** A server of the test's own; the price list route is added to it unless `route` is false. */
  server?: FakeServer;
  /** False when the test installs `GET /freedom-menu` itself. */
  route?: boolean;
  caps?: string[];
  /** A query cache of the test's own, for example one that already holds a saved copy of the list. */
  client?: AppOptions['client'];
  /** Open the screen while the phone has no connection (a cold start offline). */
  offline?: boolean;
  /**
   * Runs once the person is signed in and the phone is offline, just before the screen opens (offline opens only). Use it to put a
   * saved copy into the cache after a second sign-in in the same test, which wipes the cache the way a new person's sign-in does.
   */
  beforeOpen?: (client: QueryClient) => void;
  shared?: boolean;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
}

/** The gate in front of the screen: closed until a test opens it, so the connection can change before the screen exists. */
const gate = {
  open: false,
  listeners: new Set<() => void>(),
  subscribe(listener: () => void) {
    gate.listeners.add(listener);
    return () => {
      gate.listeners.delete(listener);
    };
  },
  release() {
    gate.open = true;
    for (const listener of [...gate.listeners]) listener();
  },
};

/** Renders nothing until the gate is released. */
function Late({ children }: { children: ReactNode }) {
  const open = useSyncExternalStore(gate.subscribe, () => gate.open, () => gate.open);
  return open ? <>{children}</> : null;
}

export async function openMenu(options: OpenOptions = {}): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  if (options.route !== false) installMenuRoute(server);

  gate.open = false;
  const screen = <FreedomMenuScreen />;
  const app = await renderWithApp(options.offline ? <Late>{screen}</Late> : screen, {
    session: 'employee',
    caps: options.caps ?? CAPS,
    server,
    manifests: [manifest],
    client: options.client,
    shared: options.shared,
  });

  if (options.offline) {
    await app.setOnline(false);
    options.beforeOpen?.(app.client);
    await act(async () => {
      gate.release();
    });
    await app.flush();
  }
  return { app, server };
}
