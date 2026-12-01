/**
 * Opens one screen of the service charge module through the test harness against the stand-in portal. Tests only.
 */
import type { ReactElement } from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, waitFor } from '@testing-library/react-native';

import type { ModuleManifest } from '@/lib/modules';
import type { FetchLike } from '@/lib/api';
import { setNetMonitor } from '@/lib/net';
import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { ACCESS_CAP, MANAGE_CAP, createPortal, installServiceChargeRoutes, type ServiceChargePortal } from './portal';

/** What every signed-in person holds for this module: the screen and the launcher tile. */
export const EVERYONE_CAPS: readonly string[] = [ACCESS_CAP, 'service_charge.menu'];
/** The same, plus the people who record the months. */
export const MANAGER_CAPS: readonly string[] = [...EVERYONE_CAPS, MANAGE_CAP];

/** The machine runs many suites at once: give a screen that waits for the fake server room. */
export function patient(): void {
  configure({ asyncUtilTimeout: 8000 });
}

/**
 * A test renderer has no native views: give any view a handle, and keep the screen reader announcements quiet. Answers the function
 * that puts only these two spies back (restoring every mock would also undo the ones the test harness made).
 */
export function quietNativeBits(): () => void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');
  const nodeHandle = jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  const announcements = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  return () => {
    nodeHandle.mockRestore();
    announcements.mockRestore();
  };
}

/** Reduce Motion on, so a count-up numeral shows its final value at once. Answers the spy, for the test to put back. */
export function reduceMotion(): jest.SpyInstance {
  return jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
}

export interface OpenOptions {
  session?: RoleName;
  /** Replaces the capabilities. Default: every signed-in person (no manage). */
  caps?: readonly string[];
  /** What the stand-in portal starts from: the months (default: six, June to November 2026). */
  portal?: Partial<ServiceChargePortal>;
  /** A server of the test's own. The service charge routes are added to it. */
  server?: FakeServer;
  /** Runs after the routes are installed and before the render. A route of the same pattern added here replaces the stand-in's. */
  customize?: (server: FakeServer, portal: ServiceChargePortal) => void;
  settings?: AppOptions['settings'];
  noJitter?: boolean;
  offline?: boolean;
  /**
   * The modules installed for this render. Default: this module only, with its manifest as it is except that nothing is written to
   * the disk: the cache is written a moment after a change, and a write of one test's answers must never land in the next test's
   * phone and answer its first read before the server does.
   */
  manifests?: readonly ModuleManifest[];
}

/** The module as the tests install it by default: the real manifest, kept off the disk (see `OpenOptions.manifests`). */
const TEST_MANIFEST: readonly ModuleManifest[] = [{ ...manifest, persist: false }];

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: ServiceChargePortal;
}

export async function openScreen(ui: ReactElement, options: OpenOptions = {}): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  const portal = installServiceChargeRoutes(server, createPortal(options.portal));
  options.customize?.(server, portal);
  const app = await renderWithApp(ui, {
    session: options.session ?? 'employee',
    caps: options.caps ?? EVERYONE_CAPS,
    server,
    manifests: options.manifests ?? TEST_MANIFEST,
    settings: options.settings,
    noJitter: options.noJitter,
    offline: options.offline,
  });
  // The one connection monitor of src/lib/net follows the harness's phone, so "offline" reaches the code that asks it.
  setNetMonitor(app.net.monitor);
  return { app, server, portal };
}

/** What `settle` needs of a harness. The screen harness and the one of the whole app both give it. */
interface Settleable {
  client: { isFetching: () => number };
  flush: () => Promise<unknown>;
}

/** Waits until nothing is on its way in the cache the app reads, so "nothing more happened" is a fair thing to check. */
export async function settle(app: Settleable): Promise<void> {
  await waitFor(() => expect(app.client.isFetching()).toBe(0));
  await app.flush();
}

/**
 * Pins "today" for a test (an ISO text; default: Monday 23 November 2026, 10:00 in Maldives, the stand-in's own "today"). Only `Date` is
 * faked, and its clock then runs on in real time; timers, promises and animation frames keep running, so `waitFor` works as in any other
 * test. Call `unpinToday` in `afterEach`.
 *
 * Do not pin a day more than about 25 days ahead of the real clock for a test that renders the app: the harness saves the query
 * cache through a throttle that waits with the clock, and a save still waiting when the real clock returns asks Node for a timer of
 * weeks, which it shortens to a millisecond, so the wait never ends and the test process never exits (seen in the manage tests).
 */
export function pinToday(at: string = '2026-11-23T10:00:00+05:00'): void {
  jest.useFakeTimers({
    now: new Date(at),
    advanceTimers: true,
    doNotFake: [
      'nextTick',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'performance',
      'hrtime',
    ],
  });
}

export function unpinToday(): void {
  jest.useRealTimers();
}

/**
 * Holds the answer of the next request for `"METHOD /path"` (the path exactly, so `/service-charge` does not catch
 * `/service-charge/current`), so a test can look at a screen while that read is still on its way. The stand-in applies the request at
 * once; the app sees the answer only once `release()` is called.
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
    // The path below the API base ("/api/v1"), so the comparison is the one the request log uses.
    const pathname = url.replace(/^https?:\/\/[^/]+/, '').split(/[?#]/)[0].replace(/^.*\/api\/v1/, '');
    if (!held && String(init.method ?? 'GET').toUpperCase() === method && pathname.replace(/\/+$/, '') === path) {
      held = true;
      await gate;
    }
    return answer;
  };
  // The harness hands this fetch to the API client when the screen renders, which is after `customize` ran. Two holds may be
  // stacked: the second wraps the first, and each keeps the answer of its own path.
  Object.defineProperty(server, 'fetch', { value: slow, configurable: true, writable: true });
  return { release };
}
