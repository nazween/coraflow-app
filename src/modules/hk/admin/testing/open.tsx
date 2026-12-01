/**
 * Opens one screen of the housekeeping admin side through the test harness against the stand-in portal. Tests only: the app never
 * imports this file.
 */
import type { ReactElement } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { AccessibilityInfo } from 'react-native';
import { waitFor } from '@testing-library/react-native';

import { createFakeServer, createTestQueryClient, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import manifest from '../../module';
import { installAdminRoutes, type AdminPortal } from './portal';

/** What a housekeeping admin holds on the portal (`HkCapabilities`): the same list the core's tests use. */
export const ADMIN_CAPS = ['hk.access', 'hk.menu', 'hk.room_service', 'hk.admin'];

export interface OpenOptions {
  session?: RoleName;
  caps?: string[];
  /** What the stand-in portal starts from. */
  portal?: Partial<AdminPortal>;
  /** A server of the test's own: routes the screen reads on mount go in BEFORE the render. The admin routes are added to it. */
  server?: FakeServer;
  /** Runs after the admin routes are installed and before the render. A route of the same pattern registered here replaces the stand-in's. */
  customize?: (server: FakeServer, portal: AdminPortal) => void;
  /** A query client of the test's own. */
  client?: QueryClient;
  /** Changes to `GET /settings/app`. */
  settings?: AppOptions['settings'];
  /** `Math.random` answers 0, so the realtime spread window collapses. */
  noJitter?: boolean;
  /** Start without a connection. */
  offline?: boolean;
  /**
   * Tell the app Reduce Motion is on (default), so numbers and bars show their final value at once and a test reads them without
   * waiting for an animation.
   */
  reduceMotion?: boolean;
  /**
   * Wait until an admin answer was read and nothing is loading, so a test never taps a control that still shows the cache of an earlier
   * test. Default true; it waits for nothing when the phone starts offline or the person cannot open admin screens.
   */
  settle?: boolean;
}

/** Numbers and bars are final at once: the theme reads Reduce Motion from this. */
export function reduceMotion(): jest.SpyInstance {
  return jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: AdminPortal;
}

/** A test renderer has no native views: give any view a handle, and keep the screen reader announcements quiet. */
export function quietNativeBits(): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
}

/**
 * The harness's query client, but its answers are stale at once. The query cache is saved to disk and restored when the next render
 * starts; with the app's 30 second stale time a cache a test left behind would count as fresh, the board would not be read, and the next
 * test would see the last test's answer. Stale at once means every render reads the stand-in portal again.
 */
function clientWithNoStaleTime(): QueryClient {
  const client = createTestQueryClient();
  client.setDefaultOptions({ queries: { retry: false, gcTime: Infinity, staleTime: 0 }, mutations: { retry: false } });
  return client;
}

const ADMIN_READ = /\/housekeeping\/admin\//;

export async function openAdmin(screen: ReactElement, options: OpenOptions = {}): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  const portal = installAdminRoutes(server, options.portal);
  options.customize?.(server, portal);
  if (options.reduceMotion !== false) reduceMotion();
  const app = await renderWithApp(screen, {
    session: options.session ?? 'admin',
    caps: options.caps ?? ADMIN_CAPS,
    server,
    manifests: [manifest],
    client: options.client ?? clientWithNoStaleTime(),
    settings: options.settings,
    noJitter: options.noJitter,
    offline: options.offline,
  });
  const asks = !options.offline && (options.caps ?? ADMIN_CAPS).includes('hk.admin');
  if (options.settle !== false && asks) {
    await waitFor(() => expect(server.requests(ADMIN_READ).length).toBeGreaterThan(0));
    await waitFor(() => expect(app.client.isFetching()).toBe(0));
    await app.flush();
  }
  return { app, server, portal };
}
