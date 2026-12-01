/**
 * Opens the sign-in and security screen through the test harness against the stand-in portal. Tests only.
 */
import React from 'react';

import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import { SecurityScreen, type SecurityScreenProps } from '../SecurityScreen';
import { installSecurityRoutes, type SecurityPortal } from './portal';

/** What an ordinary account is granted for sign-in (the server's `MeCapabilities`), and the one key that reads the screen. */
export const CAPS = ['me.access', 'me.pin', 'me.passkey', 'me.social', 'profile.access'];

export interface OpenOptions {
  /** What the stand-in portal starts from. */
  portal?: Partial<SecurityPortal>;
  caps?: string[];
  session?: RoleName;
  offline?: boolean;
  shared?: boolean;
  props?: SecurityScreenProps;
  settings?: AppOptions['settings'];
  /** Runs after the security routes are installed and before the render: a later route of the same pattern replaces the stand-in's. */
  customize?: (server: FakeServer, portal: SecurityPortal) => void;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: SecurityPortal;
}

export async function openSecurity(options: OpenOptions = {}): Promise<Opened> {
  const server = createFakeServer();
  const portal = installSecurityRoutes(server, options.portal);
  options.customize?.(server, portal);
  const app = await renderWithApp(<SecurityScreen {...options.props} />, {
    session: options.session ?? 'employee',
    caps: options.caps ?? CAPS,
    server,
    offline: options.offline,
    shared: options.shared,
    settings: options.settings,
  });
  return { app, server, portal };
}
