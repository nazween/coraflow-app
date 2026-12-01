/**
 * Opens one screen of the transport module through the test harness against the stand-in portal. Tests only.
 */
import React, { useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { act } from '@testing-library/react-native';
import type { QueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';

import type { OutboxEntry } from '@/lib/outbox';
import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { createPortal, installTransportRoutes, type TransportPortal } from './portal';
import { quietNativeBits } from './ui';

/** What a person needs to see and use the module. */
export const CAPS = ['transport.access', 'transport.menu', 'transport.manage'];

/**
 * The manifest a test installs: the module's own, but never written to disk. The harness saves the query cache a moment after it
 * changes, and a test that follows another one for the same person could restore the first test's cache as if it were fresh.
 */
export const TEST_MANIFEST = { ...manifest, persist: false };

export interface OpenOptions {
  session?: RoleName;
  caps?: string[];
  /** What the stand-in portal starts from. */
  portal?: Partial<TransportPortal>;
  server?: FakeServer;
  offline?: boolean;
  settings?: AppOptions['settings'];
  /** A query client of the test's own, holding data the phone "has already read". */
  client?: QueryClient;
  /** Runs after the routes are installed and before the render. */
  customize?: (server: FakeServer, portal: TransportPortal) => void;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: TransportPortal;
  /** Shows another screen inside the app that is open: the same one with other props, or the next one. What was read stays cached. */
  rerender: (next: ReactElement) => Promise<void>;
}

/**
 * The place the screen is shown in. It stays empty until a test opens it, so the connection can change before the screen exists: a
 * cold start without a connection (`offline: true`) is the person signed in, with the permissions the phone kept, and the screen shown
 * only after the connection has gone (a person who signs in offline never reads their permissions). `show` changes what is in it
 * without touching the providers around it.
 */
const slot = {
  shown: null as ReactNode,
  listeners: new Set<() => void>(),
  subscribe(listener: () => void) {
    slot.listeners.add(listener);
    return () => {
      slot.listeners.delete(listener);
    };
  },
  show(next: ReactNode) {
    slot.shown = next;
    for (const listener of [...slot.listeners]) listener();
  },
};

function Slot() {
  const shown = useSyncExternalStore(slot.subscribe, () => slot.shown, () => slot.shown);
  return <>{shown}</>;
}

/**
 * In a test that renders one screen there is no screen under it, so the router could never go back. These screens are always opened
 * from the boat log, so the router is told it can.
 */
function pretendAScreenIsUnderneath(): void {
  if (!router || typeof router.canGoBack !== 'function' || jest.isMockFunction(router.canGoBack)) return;
  jest.spyOn(router, 'canGoBack').mockReturnValue(true);
}

export async function openScreen(screen: ReactElement, options: OpenOptions = {}): Promise<Opened> {
  quietNativeBits();
  pretendAScreenIsUnderneath();
  const server = options.server ?? createFakeServer();
  const portal = installTransportRoutes(server, createPortal(options.portal));
  options.customize?.(server, portal);

  slot.show(null);
  const app = await renderWithApp(<Slot />, {
    session: options.session ?? 'admin',
    caps: options.caps ?? CAPS,
    server,
    manifests: [TEST_MANIFEST],
    settings: options.settings,
    client: options.client,
  });
  if (options.offline) await app.setOnline(false);
  const rerender = async (next: ReactElement) => {
    await act(async () => {
      slot.show(next);
    });
    await app.flush();
  };
  await rerender(screen);
  return { app, server, portal, rerender };
}

/** The outbox entries of this module that are still waiting (pending or in flight). */
export async function waiting(app: Pick<ScreenHarness, 'outbox'>): Promise<OutboxEntry[]> {
  return (await app.outbox().list({ module: 'transport' })).filter((entry) => entry.state === 'pending' || entry.state === 'sending');
}
