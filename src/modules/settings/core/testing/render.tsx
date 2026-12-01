import type { ReactElement } from 'react';

import { resetNetMonitor } from '@/lib/net';
import type { ModuleManifest } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';
import { createFakeServer, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import settingsManifest from '../../module';

import { initialState, installSettings, type FakeSettings, type SettingsState } from './fakeSettings';

/** What an Admin of Settings holds: the module's keys, and the keys of the screens the top list links to. */
export const ADMIN_CAPS = ['settings.access', 'settings.menu', 'settings.email_auth', 'guest_id_devices.access', 'activity_log.access'];

/**
 * The installed modules of a test: Settings itself, and a Profile module that maps the website's password page to its app route
 * (as wave A's Profile does), so the General screen can show "My password".
 */
export const MANIFESTS: readonly ModuleManifest[] = [
  settingsManifest,
  fakeManifest('profile', { links: [{ web: '/change/password', app: () => '/m/profile/password' }] }),
];

export interface SettingsScreenOptions {
  /** The capabilities of the signed-in Admin. Default: `ADMIN_CAPS`. */
  caps?: readonly string[];
  /** Start from this state instead of the default one. */
  state?: SettingsState;
  server?: FakeServer;
  /** The modules installed for this render. Default: `MANIFESTS`. */
  manifests?: readonly ModuleManifest[];
  offline?: boolean;
  /** Runs after the endpoints are installed and before the screen renders: override a route or set a failure here. */
  setup?: (server: FakeServer, fake: FakeSettings) => void;
}

export interface SettingsScreenHarness extends ScreenHarness {
  fake: FakeSettings;
}

/** Renders one screen of the module as an Admin, with the stateful Settings endpoints installed on the fake server. */
export async function renderSettingsScreen(ui: ReactElement, options: SettingsScreenOptions = {}): Promise<SettingsScreenHarness> {
  // The shared connection monitor lives as long as the test file: forget it so the harness's fake NetInfo is read afresh.
  resetNetMonitor();
  const server = options.server ?? createFakeServer();
  const fake = installSettings(server, options.state ?? initialState());
  options.setup?.(server, fake);
  const app = await renderWithApp(ui, {
    server,
    session: 'admin',
    caps: options.caps ?? ADMIN_CAPS,
    manifests: options.manifests ?? MANIFESTS,
    offline: options.offline,
  });
  return Object.assign(app, { fake });
}
