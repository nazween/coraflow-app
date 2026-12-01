/**
 * Opens the approver's screens through the test harness against the stand-ins for the staff and the approver endpoints. Tests only.
 */
import React from 'react';

import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type ScreenHarness } from '@/testing';

import manifest from '../../module';
import { WifiScreen } from '../../screens/WifiScreen';
import { installWifiRoutes, type WifiPortal } from '../../testing/portal';
import { WifiRequestsScreen } from '../WifiRequestsScreen';
import { installAdminRoutes, type AdminPortal } from './portal';

/** What the approver account holds. */
export const APPROVER_CAPS = ['wifi.access', 'wifi.menu', 'wifi.admin'];
/** What a person who may use WiFi but not approve holds. */
export const STAFF_CAPS = ['wifi.access', 'wifi.menu'];

export interface OpenedApprover {
  app: ScreenHarness;
  server: FakeServer;
  /** The person's own WiFi (GET /wifi). */
  portal: WifiPortal;
  /** The approver's requests, codes and people. */
  admin: AdminPortal;
}

export interface ApproverOptions {
  /** The screen to render. Default: the WiFi screen. `requests` is the route /m/wifi/requests. */
  start?: 'screen' | 'requests';
  caps?: string[];
  portal?: Partial<WifiPortal>;
  admin?: Partial<AdminPortal>;
  server?: FakeServer;
  settings?: AppOptions['settings'];
  /** Runs after the routes are installed and before the render. */
  customize?: (server: FakeServer, admin: AdminPortal, portal: WifiPortal) => void;
}

/** Renders any element with the module installed, on a server that has the staff and the approver routes. */
export async function openWith(element: React.ReactElement, options: ApproverOptions = {}): Promise<OpenedApprover> {
  const server = options.server ?? createFakeServer();
  const portal = installWifiRoutes(server, { isApprover: true, pendingRequests: 3, ...options.portal });
  const admin = installAdminRoutes(server, options.admin);
  options.customize?.(server, admin, portal);
  const app = await renderWithApp(element, {
    session: 'employee',
    caps: options.caps ?? APPROVER_CAPS,
    server,
    manifests: [manifest],
    settings: options.settings,
  });
  return { app, server, portal, admin };
}

/** The WiFi screen (or the Requests route) as the approver sees it. */
export function openApprover(options: ApproverOptions = {}): Promise<OpenedApprover> {
  return openWith(options.start === 'requests' ? <WifiRequestsScreen /> : <WifiScreen />, options);
}
