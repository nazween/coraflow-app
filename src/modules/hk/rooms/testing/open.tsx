/**
 * Opens one screen of the housekeeping module through the test harness against the stand-in portal. Tests only.
 */
import type { ReactElement } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { AccessibilityInfo } from 'react-native';
import { waitFor } from '@testing-library/react-native';

import type { FetchLike } from '@/lib/api';
import { createFakeServer, createTestQueryClient, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import { resetLive } from '../../live';
import manifest from '../../module';
import { resetHkOutbox } from '../../outbox';
import { clearRejections } from '../../rejections';
import { clearInflight } from '../pending';
import { installHkRoutes, type HkPortal } from './portal';

/** What a room attendant holds on the portal (`HkCapabilities`). */
export const ATTENDANT_CAPS = ['hk.access', 'hk.menu', 'hk.attendant', 'hk.room_service'];
export const ADMIN_CAPS = ['hk.access', 'hk.menu', 'hk.room_service', 'hk.minibar', 'hk.admin'];
export const MINIBAR_CAPS = ['hk.access', 'hk.menu', 'hk.minibar', 'hk.minibar_attendant'];

export interface OpenOptions {
  session?: RoleName;
  caps?: string[];
  /** What the stand-in portal starts from. */
  portal?: Partial<HkPortal>;
  /** A server of the test's own: routes the screen reads on mount go in BEFORE the render. The housekeeping routes are added to it. */
  server?: FakeServer;
  /** Runs after the routes are installed and before the render. A later route of the same pattern replaces the stand-in's. */
  customize?: (server: FakeServer, portal: HkPortal) => void;
  /** A query client of the test's own. */
  client?: QueryClient;
  /** Changes to `GET /settings/app`, for a realtime test. */
  settings?: AppOptions['settings'];
  /** `Math.random` answers 0, so the realtime spread window collapses. */
  noJitter?: boolean;
  /**
   * Wait until My rooms has been read from the portal and nothing is loading, so a test never taps a card that still shows the cache of
   * an earlier test (the query cache is saved to disk, and a save can land after the next test has started). Default true.
   */
  settle?: boolean;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: HkPortal;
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
 * starts; with the app's 30 second stale time a cache a test left behind would count as fresh, My rooms would not be read, and the
 * next test would see the last test's rooms. Stale at once means every render reads the stand-in portal again.
 */
function clientWithNoStaleTime(): QueryClient {
  const client = createTestQueryClient();
  client.setDefaultOptions({ queries: { retry: false, gcTime: Infinity, staleTime: 0 }, mutations: { retry: false } });
  return client;
}

export async function openHk(screen: ReactElement, options: OpenOptions = {}): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  const portal = installHkRoutes(server, options.portal);
  options.customize?.(server, portal);
  const app = await renderWithApp(screen, {
    session: options.session ?? 'employee',
    caps: options.caps ?? ATTENDANT_CAPS,
    server,
    manifests: [manifest],
    client: options.client ?? clientWithNoStaleTime(),
    settings: options.settings,
    noJitter: options.noJitter,
  });
  if (options.settle !== false) {
    await waitFor(() => expect(server.requests('GET /housekeeping/rooms').length).toBeGreaterThan(0));
    await waitFor(() => expect(app.client.isFetching()).toBe(0));
    await app.flush();
  }
  return { app, server, portal };
}

/**
 * Holds the answer of the next request that matches `"METHOD /path"` (for example `'POST /housekeeping/visits/autosave'`), so a test
 * can tap while a write is still on its way. The stand-in portal applies the request at once, as it would on a slow network; the app
 * sees the answer only once `release()` is called.
 */
export function holdNextAnswer(server: FakeServer, match: string): { release: () => void } {
  const [method, path] = match.split(' ');
  const send = server.fetch;
  let held = false;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const slow: FetchLike = async (url, init) => {
    const answer = await send(url, init);
    if (!held && String(init.method ?? 'GET').toUpperCase() === method && url.includes(path ?? '')) {
      held = true;
      await gate;
    }
    return answer;
  };
  // The harness hands this fetch to the API client when the screen renders, which is after `customize` ran.
  Object.defineProperty(server, 'fetch', { value: slow, configurable: true, writable: true });
  return { release };
}

/** Everything the module keeps in memory between two tests: refusals, writes in flight, the live chain and the bound client. */
export function resetHkState(): void {
  clearRejections();
  clearInflight();
  resetLive();
  resetHkOutbox();
}
