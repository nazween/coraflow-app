/**
 * Opens My Room through the test harness against the stand-in portal. Tests only.
 *
 * `offline: true` opens the screen while the phone has no connection, with the person signed in and their permissions known (as on
 * a real phone, which keeps them from the last time it was online). The harness's own `offline` option cannot do that: a person who
 * signs in offline never gets to read their permissions, and the screen would say "no access".
 */
import React, { useSyncExternalStore, type ReactNode } from 'react';
import { act } from '@testing-library/react-native';

import { NavigationContext } from 'expo-router/build/react-navigation/core';

import { createFakeServer, ok, renderWithApp, type AppOptions, type FakeServer, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { MyRoomScreen } from '../screens/MyRoomScreen';
import { CAPS, NOW, answer, installRoomRoute, roomAnswer, type WireRoom } from './portal';

export interface OpenOptions {
  /** The room the portal answers. Default: room A-07 with a captain who is somebody else. `null`: a person without a room. */
  room?: WireRoom | null;
  /** A server of the test's own, for a route that changes between calls. Its `GET /me/room` is not touched. */
  server?: FakeServer;
  /** Hold the answer back until this promise settles (the loading state). */
  hold?: Promise<unknown>;
  /** Props of the screen: a fixed clock, so the captain's week does not follow the real date. */
  now?: number;
  /** Open the screen while the phone has no connection. */
  offline?: boolean;
}

/** The options of the harness that `openRoom` passes on (`caps`, `session`, `client`, `settings`, `noJitter`, `manifests`). */
export type HarnessOptions = Pick<AppOptions, 'caps' | 'session' | 'client' | 'settings' | 'noJitter' | 'manifests'>;

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
}

/** The gate in front of the screen: closed until the connection has changed, so the screen does not exist before then. */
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

/**
 * Renders the screen inside every provider of the app, signed in as the ordinary person, with `GET /me/room` on the fake server.
 * A route that is already on a server of the test's own is kept. Only this module is installed unless the test says otherwise,
 * so a module another task is writing cannot change what these tests see.
 */
export async function openRoom(options: OpenOptions & HarnessOptions = {}, ui?: React.ReactElement): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  if (!options.server) {
    installRoomRoute(server, ok(answer(options.room === undefined ? roomAnswer() : options.room)), { hold: options.hold });
  }
  const { room: _room, hold: _hold, now, manifests, offline, ...harness } = options;
  const screen = ui ?? <MyRoomScreen now={now ?? NOW} />;

  gate.open = false;
  const app = await renderWithApp(offline ? <Late>{screen}</Late> : screen, {
    session: 'employee',
    caps: CAPS,
    ...harness,
    manifests: manifests ?? [manifest],
    server,
  });

  if (offline) {
    await app.setOnline(false);
    await act(async () => {
      gate.release();
    });
    await app.flush();
  }
  return { app, server };
}

/** The screen inside a stand-in navigator, so a test can blur it and focus it again. */
export function withNavigation(navigation: { value: unknown }, now: number = NOW): React.ReactElement {
  return (
    <NavigationContext.Provider value={navigation.value as never}>
      <MyRoomScreen now={now} />
    </NavigationContext.Provider>
  );
}
