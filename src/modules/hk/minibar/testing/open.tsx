/**
 * Opens one Minibar screen through the test harness against the stand-in portal, and the small helpers its tests share. Tests only.
 */
import type { ReactElement } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createFakeServer, createTestQueryClient, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';
import { toastStore } from '@/ui/overlays/toast';

import manifest from '../../module';
import { ADMIN_CAPS, MINIBAR_CAPS, holdNextAnswer, quietNativeBits, resetHkState } from '../../rooms/testing/open';
import { resetCardEvents } from '../hooks';
import { resetDraftBook } from '../progress';
import { installMinibarRoutes, type MinibarPortal } from './portal';

export { ADMIN_CAPS, MINIBAR_CAPS, holdNextAnswer, quietNativeBits };

export interface OpenOptions {
  session?: RoleName;
  caps?: string[];
  /** What the stand-in portal starts from. */
  portal?: Partial<MinibarPortal>;
  /** A server of the test's own: routes the screen reads on mount go in BEFORE the render. The Minibar routes are added to it. */
  server?: FakeServer;
  /** Runs after the routes are installed and before the render. A later route of the same pattern replaces the stand-in's. */
  customize?: (server: FakeServer, portal: MinibarPortal) => void;
  /** Changes to `GET /settings/app`, for a realtime test. */
  settings?: AppOptions['settings'];
  /** `Math.random` answers 0, so the realtime spread window collapses. */
  noJitter?: boolean;
  /** Start without a connection. */
  offline?: boolean;
  /**
   * Wait until the board was read from the portal and nothing is loading. Default true; pass false where nothing is read (a forbidden
   * person, a phone that starts offline).
   */
  settle?: boolean;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: MinibarPortal;
}

/**
 * The harness's query client, but its answers are stale at once: the query cache is saved to disk and restored when the next render
 * starts, and with the app's 30 second stale time a board a test left behind would count as fresh and the next test would see it.
 */
function clientWithNoStaleTime(): QueryClient {
  const client = createTestQueryClient();
  client.setDefaultOptions({ queries: { retry: false, gcTime: Infinity, staleTime: 0 }, mutations: { retry: false } });
  return client;
}

export async function openMinibar(ui: ReactElement, options: OpenOptions = {}): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  const portal = installMinibarRoutes(server, options.portal);
  options.customize?.(server, portal);
  const app = await renderWithApp(ui, {
    session: options.session ?? 'employee',
    caps: options.caps ?? MINIBAR_CAPS,
    server,
    manifests: [manifest],
    client: clientWithNoStaleTime(),
    settings: options.settings,
    noJitter: options.noJitter,
    offline: options.offline,
  });
  if (options.settle !== false) {
    await waitFor(() => expect(server.requests('GET /housekeeping/minibar').length).toBeGreaterThan(0));
    await waitFor(() => expect(app.client.isFetching()).toBe(0));
    await app.flush();
  }
  return { app, server, portal };
}

// ---------------------------------------------------------------------------------------------------------
// Finding and working a card
// ---------------------------------------------------------------------------------------------------------

/** The test id of a card's button on the board. */
export const rowId = (card: string): string => `hk-minibar-card-${card}`;

/** The one button with this name on screen. */
export function button(name: string) {
  return screen.getByRole('button', { name });
}

/** Presses the one button with this name. */
export async function press(name: string, times = 1): Promise<void> {
  for (let turn = 0; turn < times; turn += 1) await fireEvent.press(button(name));
}

/** Opens a card's sheet from the board. */
export async function openCard(card: string): Promise<void> {
  await fireEvent.press(await screen.findByTestId(rowId(card)));
  await screen.findByTestId('hk-minibar-sheet');
}

/** Closes the open sheet with its close button. */
export async function closeSheet(): Promise<void> {
  await fireEvent.press(screen.getByTestId('sheet-close'));
  await waitFor(() => expect(screen.queryByTestId('hk-minibar-sheet')).toBeNull());
}

/**
 * The words of the toast on screen. They are read from the toast store, as the league module's tests do: while a sheet is open the
 * testing library treats the toast layer as hidden, so it cannot be found in the tree.
 */
export async function toastText(): Promise<string> {
  await waitFor(() => expect(toastStore.get().current?.message).toBeTruthy());
  return toastStore.get().current?.message ?? '';
}

/** Everything the module keeps in memory between two tests: refusals, writes in flight, the bound client, the typed drafts and the event lines. */
export function resetMinibarState(): void {
  resetHkState();
  resetDraftBook();
  resetCardEvents();
}
