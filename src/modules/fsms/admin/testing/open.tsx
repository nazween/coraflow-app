/**
 * Opens one screen of the reports, settings and access of food safety through the test harness against the stand-in portals (the
 * board's and the admin's). Tests only.
 */
import type { ReactElement } from 'react';

import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import { COOK_CAPS, TEST_MANIFEST, VERIFIER_CAPS } from '../../board/testing/open';
import { installFsmsRoutes, type FsmsPortal } from '../../board/testing/portal';
import { installAdminRoutes, type AdminPortal } from './portal';

/** What an FSMS admin holds: the module, the forms, the reports and the settings. */
export const ADMIN_CAPS = [...VERIFIER_CAPS, 'fsms.admin'];

export { COOK_CAPS, VERIFIER_CAPS };

export interface OpenOptions {
  session?: RoleName;
  caps?: string[];
  /** What the admin stand-in starts from (the settings, the report, the people, the refusals). */
  admin?: Partial<AdminPortal>;
  /** What the board's stand-in starts with. */
  portal?: Partial<FsmsPortal>;
  /** A server of the test's own. Both stand-ins add their routes to it. */
  server?: FakeServer;
  shared?: boolean;
  settings?: AppOptions['settings'];
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  admin: AdminPortal;
}

export async function openAdmin(screen: ReactElement, options: OpenOptions = {}): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  const admin = installAdminRoutes(server, options.admin);
  installFsmsRoutes(server, options.portal);
  const app = await renderWithApp(screen, {
    session: options.session ?? 'employee',
    caps: options.caps ?? ADMIN_CAPS,
    server,
    manifests: [TEST_MANIFEST],
    shared: options.shared,
    settings: options.settings,
  });
  return { app, server, admin };
}
