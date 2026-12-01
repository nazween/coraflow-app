/**
 * Opens one screen of the buggy module through the test harness against the stand-in portal. Tests only.
 *
 * `offline: true` is a cold start without a connection: the person is signed in (their permissions are known, as they are on a real
 * phone, which keeps them from the last time it was online) and the screen is shown only after the connection has gone. The
 * harness's own `offline` option cannot do that, because a person who signs in offline never reads their permissions.
 */
import React, { useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { act } from '@testing-library/react-native';
import type { QueryClient } from '@tanstack/react-query';

import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { installBuggyRoutes, type BuggyPortal } from './portal';

/** What a person needs to see the module; with `buggy.request` they may also ask for maintenance. */
export const CAPS = ['buggy.access', 'buggy.menu'];
export const REQUESTER_CAPS = [...CAPS, 'buggy.request'];
export const MANAGER_CAPS = [...CAPS, 'buggy.manage'];

/**
 * The manifest a test installs: the module's own, but never written to disk. The harness saves the query cache a moment after it
 * changes, and a test that follows another one for the same person can restore the first test's cache as if it were fresh. A test
 * that wants saved data seeds the query client itself (`beforeShow`).
 */
export const TEST_MANIFEST = { ...manifest, persist: false };

export interface OpenOptions {
  session?: RoleName;
  caps?: string[];
  /** What the stand-in portal starts from. */
  portal?: Partial<BuggyPortal>;
  /** A server of the test's own (routes it needs before the render go in first). The buggy routes are added to it. */
  server?: FakeServer;
  offline?: boolean;
  shared?: boolean;
  client?: QueryClient;
  settings?: AppOptions['settings'];
  /** The random waits of the app collapse to nothing: for a realtime test. */
  noJitter?: boolean;
  /** Runs after the routes are installed and before the render: a later route of the same pattern replaces the stand-in's. */
  customize?: (server: FakeServer, portal: BuggyPortal) => void;
  /** Runs once the person is signed in. With `offline` the connection is gone and the screen is not shown yet, so seed the cache here. */
  beforeShow?: (app: ScreenHarness) => void | Promise<void>;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: BuggyPortal;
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

function Late({ children }: { children: ReactNode }) {
  const open = useSyncExternalStore(gate.subscribe, () => gate.open, () => gate.open);
  return open ? <>{children}</> : null;
}

export async function openScreen(screen: ReactElement, options: OpenOptions = {}): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  const portal = installBuggyRoutes(server, options.portal);
  options.customize?.(server, portal);

  gate.open = false;
  const app = await renderWithApp(options.offline ? <Late>{screen}</Late> : screen, {
    session: options.session ?? 'employee',
    caps: options.caps ?? REQUESTER_CAPS,
    server,
    manifests: [TEST_MANIFEST],
    shared: options.shared,
    settings: options.settings,
    noJitter: options.noJitter,
    client: options.client,
  });

  if (options.offline) {
    await app.setOnline(false);
    await options.beforeShow?.(app);
    await act(async () => {
      gate.release();
    });
    await app.flush();
  } else {
    await options.beforeShow?.(app);
  }
  return { app, server, portal };
}
