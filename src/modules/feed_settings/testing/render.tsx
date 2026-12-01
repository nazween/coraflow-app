import type { ReactElement } from 'react';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import { ADMIN_CAPS, installFeedSettings, type FakeFeedSettings, type RawSettings } from './fakeFeedSettings';

export interface FeedScreenOptions {
  /** The capabilities of the signed-in Admin. Default: `feed_settings.access` and the Settings keys. */
  caps?: readonly string[];
  /** Start from this answer instead of the default one. */
  settings?: RawSettings;
  server?: FakeServer;
  /** Runs after the endpoints are installed and before the screen renders: override a route or set a failure here. */
  setup?: (server: FakeServer, fake: FakeFeedSettings) => void;
}

export interface FeedScreenHarness extends ScreenHarness {
  fake: FakeFeedSettings;
}

/** Renders one screen of the module as an Admin, with the stateful feed settings endpoints installed on the fake server. */
export async function renderFeedScreen(ui: ReactElement, options: FeedScreenOptions = {}): Promise<FeedScreenHarness> {
  // The shared connection monitor lives as long as the test file: forget it so the harness's fake NetInfo is read afresh.
  resetNetMonitor();
  const server = options.server ?? createFakeServer();
  const fake = installFeedSettings(server, options.settings);
  options.setup?.(server, fake);
  const app = await renderWithApp(ui, { server, session: 'admin', caps: options.caps ?? ADMIN_CAPS });
  return Object.assign(app, { fake });
}
