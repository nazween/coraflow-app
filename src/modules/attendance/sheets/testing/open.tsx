/**
 * Opens one screen of the attendance module through the test harness against the stand-in portal. Tests only.
 */
import React, { useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { act } from '@testing-library/react-native';
import type { QueryClient } from '@tanstack/react-query';

import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import manifest from '../../module';

import { installAttendanceRoutes, type AttendancePortal } from './portal';

/** What a person needs to see the module and use it. */
export const CAPS = ['attendance.access', 'attendance.menu', 'attendance.use'];
export const HOD_CAPS = [...CAPS, 'attendance.sign'];
export const HR_CAPS = [...CAPS, 'attendance.hr'];
export const SYSADMIN_CAPS = [...CAPS, 'attendance.create_for', 'attendance.hr'];

export interface OpenOptions {
  session?: RoleName;
  caps?: string[];
  /** What the stand-in portal starts from. */
  portal?: Partial<AttendancePortal>;
  server?: FakeServer;
  offline?: boolean;
  client?: QueryClient;
  settings?: AppOptions['settings'];
  /** Runs after the routes are installed and before the render. */
  customize?: (server: FakeServer, portal: AttendancePortal) => void;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: AttendancePortal;
}

/**
 * The gate in front of the screen: closed until a test opens it, so the connection can change before the screen exists. A cold start
 * without a connection (`offline: true`) is the person signed in, with the permissions the phone kept, and the screen shown only
 * after the connection has gone: the harness's own `offline` option cannot do that, because a person who signs in offline never
 * reads their permissions.
 */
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
  const portal = installAttendanceRoutes(server, options.portal);
  options.customize?.(server, portal);

  gate.open = false;
  const app = await renderWithApp(options.offline ? <Late>{screen}</Late> : screen, {
    session: options.session ?? 'employee',
    caps: options.caps ?? CAPS,
    server,
    manifests: [manifest],
    settings: options.settings,
    client: options.client,
  });
  if (options.offline) {
    await app.setOnline(false);
    await act(async () => {
      gate.release();
    });
    await app.flush();
  }
  return { app, server, portal };
}
