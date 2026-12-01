/**
 * Opens the WiFi screen through the test harness against the stand-in portal. Tests only.
 *
 * `offline: true` is a cold start without a connection: the person is signed in (their permissions are known, as they are on a
 * real phone, which keeps them from the last time it was online) and the screen is opened while the phone has no connection. The
 * harness's own `offline` option cannot do that, because a person who signs in offline never gets to read their permissions.
 */
import React, { useSyncExternalStore, type ReactNode } from 'react';
import { act } from '@testing-library/react-native';

import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { WifiScreen, type WifiScreenProps } from '../screens/WifiScreen';
import { installWifiRoutes, type WifiPortal } from './portal';

/** The two keys a person needs to see the module: the screen's own check and the launcher tile. */
export const CAPS = ['wifi.access', 'wifi.menu'];

export interface OpenOptions {
  /** What the stand-in portal starts from. */
  portal?: Partial<WifiPortal>;
  /** A server of the test's own (routes it needs before the render go in first). The WiFi routes are added to it. */
  server?: FakeServer;
  caps?: string[];
  /** Open the screen while the phone has no connection (a cold start offline). */
  offline?: boolean;
  shared?: boolean;
  props?: WifiScreenProps;
  settings?: AppOptions['settings'];
  noJitter?: boolean;
  /** Runs after the WiFi routes are installed and before the render: a later route of the same pattern replaces the stand-in's. */
  customize?: (server: FakeServer, portal: WifiPortal) => void;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: WifiPortal;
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

export async function openWifi(options: OpenOptions = {}): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  const portal = installWifiRoutes(server, options.portal);
  options.customize?.(server, portal);

  gate.open = false;
  const screen = <WifiScreen {...options.props} />;
  const app = await renderWithApp(options.offline ? <Late>{screen}</Late> : screen, {
    session: 'employee',
    caps: options.caps ?? CAPS,
    server,
    manifests: [manifest],
    shared: options.shared,
    settings: options.settings,
    noJitter: options.noJitter,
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
