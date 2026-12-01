/**
 * Opens one screen of the food safety module through the test harness against the stand-in portal. Tests only.
 */
import type { ReactElement } from 'react';
import type { QueryClient } from '@tanstack/react-query';

import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import manifest from '../../module';
import { installFsmsRoutes, type FsmsPortal } from './portal';

/** What a person needs to see the module; with `fsms.enter` they may also fill in the forms they were given. */
export const READ_CAPS = ['fsms.access', 'fsms.menu'];
export const COOK_CAPS = [...READ_CAPS, 'fsms.enter'];
export const VERIFIER_CAPS = [...COOK_CAPS, 'fsms.verify'];
export const ADMIN_CAPS = [...VERIFIER_CAPS, 'fsms.admin'];

/**
 * The manifest a test installs: the module's own, but never written to disk. The harness saves the query cache a moment after it
 * changes, and a test that follows another one for the same person can restore the first test's cache as if it were fresh.
 */
export const TEST_MANIFEST = { ...manifest, persist: false };

export interface OpenOptions {
  session?: RoleName;
  caps?: string[];
  /** What the stand-in portal starts from. */
  portal?: Partial<FsmsPortal>;
  /** A server of the test's own. The food safety routes are added to it. */
  server?: FakeServer;
  shared?: boolean;
  client?: QueryClient;
  settings?: AppOptions['settings'];
  /** The random waits of the app collapse to nothing: for a realtime test. */
  noJitter?: boolean;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: FsmsPortal;
}

export async function openScreen(screen: ReactElement, options: OpenOptions = {}): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  const portal = installFsmsRoutes(server, options.portal);
  const app = await renderWithApp(screen, {
    session: options.session ?? 'employee',
    caps: options.caps ?? COOK_CAPS,
    server,
    manifests: [TEST_MANIFEST],
    shared: options.shared,
    settings: options.settings,
    noJitter: options.noJitter,
    client: options.client,
  });
  return { app, server, portal };
}
