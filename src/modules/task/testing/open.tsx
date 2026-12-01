/**
 * Opens one screen of the task module through the test harness against the stand-in portal. Tests only.
 *
 * `offline: true` is a cold start without a connection: the person is signed in (their permissions are known, as they are on a real
 * phone, which keeps them from the last time it was online) and the screen is shown only after the connection has gone.
 *
 * Every screen is held back until the saved query cache has been restored, and then whatever was restored for this module is
 * dropped (unless the test brought its own client). The app's persister saves at most once a second, so a save queued by one
 * test can land on disk after the next test has signed in the same fixture person; without this, that test would be shown the
 * tasks of the test before it. A test that wants a cached task seeds it in `beforeShow`.
 */
import React, { useEffect, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { act, waitFor } from '@testing-library/react-native';
import { useIsRestoring, type QueryClient } from '@tanstack/react-query';

import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { installTaskRoutes, type TaskPortal } from './portal';

/** What a person needs to see the module and use it: every signed-in person has these. */
export const CAPS = ['task.access', 'task.menu', 'task.create'];

export interface OpenOptions {
  session?: RoleName;
  caps?: string[];
  /** What the stand-in portal starts from. */
  portal?: Partial<TaskPortal>;
  /** A server of the test's own (routes it needs before the render go in first). The task routes are added to it. */
  server?: FakeServer;
  offline?: boolean;
  /**
   * Kept for the tests that say so. Every screen is now held back until `beforeShow` has run (see the top of this file); `hold`
   * no longer changes anything.
   */
  hold?: boolean;
  shared?: boolean;
  client?: QueryClient;
  settings?: AppOptions['settings'];
  /** Runs after the routes are installed and before the render: a later route of the same pattern replaces the stand-in's. */
  customize?: (server: FakeServer, portal: TaskPortal) => void;
  /**
   * Runs once the person is signed in and the saved cache has been restored and cleared, before the screen is shown. With `offline`
   * the connection is gone by then. Seed the cache here.
   */
  beforeShow?: (app: ScreenHarness) => void | Promise<void>;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: TaskPortal;
}

/** The gate in front of the screen: closed until a test opens it, so the connection can change before the screen exists. */
const gate = {
  open: false,
  /** Whether the query provider is still restoring the saved cache, as the gate last saw it. */
  restoring: true,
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

function Late({ children }: { children: ReactNode }) {
  const open = useSyncExternalStore(gate.subscribe, () => gate.open, () => gate.open);
  const restoring = useIsRestoring();
  useEffect(() => {
    gate.restoring = restoring;
  }, [restoring]);
  return open ? <>{children}</> : null;
}

export async function openScreen(screen: ReactElement, options: OpenOptions = {}): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  const portal = installTaskRoutes(server, options.portal);
  options.customize?.(server, portal);

  gate.open = false;
  gate.restoring = true;
  const app = await renderWithApp(<Late>{screen}</Late>, {
    session: options.session ?? 'employee',
    caps: options.caps ?? CAPS,
    server,
    manifests: [manifest],
    shared: options.shared,
    settings: options.settings,
    client: options.client,
  });

  // The restore runs once the person is signed in; what it brings back belongs to an earlier test.
  await waitFor(() => {
    if (gate.restoring) throw new Error('The saved query cache is still being restored');
  });
  if (!options.client) app.client.removeQueries({ queryKey: [manifest.id] });

  if (options.offline) await app.setOnline(false);
  await options.beforeShow?.(app);
  await act(async () => {
    gate.release();
  });
  await app.flush();
  return { app, server, portal };
}
