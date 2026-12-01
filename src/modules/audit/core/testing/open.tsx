/**
 * Opens one screen of the audit module through the test harness against the stand-in portal. Tests only.
 *
 * Every screen is held back until the saved query cache has been restored, and then whatever was restored for this module is dropped (unless
 * the test brought its own client): the app's persister saves at most once a second, so a save queued by one test can land on disk after the
 * next test has signed in the same fixture person, and that test would be shown the data of the test before it.
 */
import React, { useEffect, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { act, waitFor } from '@testing-library/react-native';
import { useIsRestoring, type QueryClient } from '@tanstack/react-query';

import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import manifest from '../../module';
import { installAuditRoutes, type AuditPortal } from './portal';

/** What an inspector (the audit role that records inspections) holds. */
export const INSPECTOR_CAPS = ['audit.access', 'audit.menu', 'audit.inspections', 'audit.actions', 'audit.issues'];
/** A manager: everything but `audit.all`. */
export const MANAGER_CAPS = [...INSPECTOR_CAPS, 'audit.templates', 'audit.investigations', 'audit.schedules', 'audit.analytics', 'audit.assets', 'audit.training', 'audit.activity_log', 'audit.settings'];
/** An audit admin (and the portal's Admin): all twelve. */
export const ADMIN_CAPS = [...MANAGER_CAPS, 'audit.all'];
/** A viewer: past the portal's rule, and nothing else (the website grants a viewer no permission). */
export const VIEWER_CAPS = ['audit.access', 'audit.menu'];

export interface OpenOptions {
  session?: RoleName;
  caps?: string[];
  portal?: Partial<AuditPortal>;
  server?: FakeServer;
  offline?: boolean;
  shared?: boolean;
  client?: QueryClient;
  settings?: AppOptions['settings'];
  /** Runs after the routes are installed and before the render: a later route of the same pattern replaces the stand-in's. */
  customize?: (server: FakeServer, portal: AuditPortal) => void;
  /** Runs once the person is signed in and the saved cache has been restored and cleared, before the screen is shown. */
  beforeShow?: (app: ScreenHarness) => void | Promise<void>;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: AuditPortal;
}

const gate = {
  open: false,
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
  const portal = installAuditRoutes(server, options.portal);
  options.customize?.(server, portal);

  gate.open = false;
  gate.restoring = true;
  const app = await renderWithApp(<Late>{screen}</Late>, {
    session: options.session ?? 'employee',
    caps: options.caps ?? INSPECTOR_CAPS,
    server,
    manifests: [manifest],
    shared: options.shared,
    settings: options.settings,
    client: options.client,
  });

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
