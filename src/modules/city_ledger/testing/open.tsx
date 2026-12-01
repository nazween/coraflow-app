/**
 * Opens the City Ledger screens through the test harness against the stand-in portal. Tests only.
 */
import React from 'react';
import { configure } from '@testing-library/react-native';

import { createFakeServer, renderWithApp, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { LedgerScreen, type LedgerScreenProps } from '../screens/LedgerScreen';
import { StaffLedgerScreen, type StaffLedgerScreenProps } from '../screens/StaffLedgerScreen';
import { CAPS_ADMIN, CAPS_STAFF, NOW, createPortalState, installLedgerRoutes, type InstallOptions, type PortalState } from './portal';

/** The machine runs many suites at once: give a screen that waits for the fake server room. */
export function patient(): void {
  configure({ asyncUtilTimeout: 8000 });
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  state: PortalState;
}

export interface OpenOptions extends InstallOptions {
  state?: Partial<PortalState>;
  server?: FakeServer;
  /** A staff member (default) or a ledger administrator. */
  admin?: boolean;
  caps?: string[];
  session?: RoleName;
  props?: Partial<LedgerScreenProps>;
  offline?: boolean;
}

export async function openLedger(options: OpenOptions = {}): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  const state = createPortalState(options.state);
  installLedgerRoutes(server, state, { holdLedger: options.holdLedger, holdAdmin: options.holdAdmin });
  const app = await renderWithApp(<LedgerScreen now={NOW} {...options.props} />, {
    session: options.session ?? (options.admin ? 'admin' : 'employee'),
    caps: options.caps ?? (options.admin ? CAPS_ADMIN : CAPS_STAFF),
    server,
    manifests: [manifest],
    offline: options.offline,
  });
  return { app, server, state };
}

export interface OpenStaffOptions extends InstallOptions {
  state?: Partial<PortalState>;
  server?: FakeServer;
  caps?: string[];
  props?: Partial<StaffLedgerScreenProps>;
  staffId?: string;
}

export async function openStaff(options: OpenStaffOptions = {}): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  const state = createPortalState(options.state);
  installLedgerRoutes(server, state, { holdStaff: options.holdStaff });
  const app = await renderWithApp(<StaffLedgerScreen staffId={options.staffId ?? 'TEST0001'} now={NOW} {...options.props} />, {
    session: 'admin',
    caps: options.caps ?? CAPS_ADMIN,
    server,
    manifests: [manifest],
  });
  return { app, server, state };
}
