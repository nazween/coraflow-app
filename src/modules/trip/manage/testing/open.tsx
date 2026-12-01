/**
 * Opens a screen of part 2 through the test harness against the stand-in portal. Tests only.
 */
import React from 'react';

import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import { testManifest } from '../../testing/manifest';
import type { WireDetail, WirePerson } from '../../testing/portal';
import { ManageScreen } from '../screens/ManageScreen';
import { PeopleScreen } from '../screens/PeopleScreen';
import { RollCallScreen } from '../screens/RollCallScreen';
import { SecurityBoardScreen } from '../screens/SecurityBoardScreen';
import { TripFormScreen } from '../screens/TripFormScreen';
import { MANAGE_CAPS, createManagePortal, installManageRoutes, type ManagePortal } from './portal';

export interface OpenOptions {
  /** The trips the stand-in portal serves. */
  trips?: WireDetail[];
  /** The staff the candidates search can find. */
  candidates?: WirePerson[];
  /** A server of the test's own; the routes are added to it unless `routes` is false. */
  server?: FakeServer;
  routes?: boolean;
  caps?: string[];
  session?: RoleName;
  client?: AppOptions['client'];
  /** The phone is offline from the start. */
  offline?: boolean;
  /** Runs after the routes are installed and before the screen is drawn: put the stand-in portal in the state the test needs. */
  setup?: (portal: ManagePortal, server: FakeServer) => void;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: ManagePortal;
}

async function open(screen: React.ReactElement, options: OpenOptions): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  const portal = createManagePortal(options.trips ?? [], options.candidates ?? []);
  if (options.routes !== false) installManageRoutes(server, portal);
  options.setup?.(portal, server);
  const app = await renderWithApp(screen, {
    session: options.session ?? 'hod',
    caps: options.caps ?? MANAGE_CAPS,
    server,
    manifests: [testManifest],
    client: options.client,
    offline: options.offline,
  });
  return { app, server, portal };
}

export const openManage = (options: OpenOptions & { tab?: string } = {}) => open(<ManageScreen tab={options.tab} />, options);
export const openNewTrip = (options: OpenOptions = {}) => open(<TripFormScreen intent="create" />, options);
export const openEditTrip = (id: number | string, options: OpenOptions = {}) => open(<TripFormScreen intent="edit" id={String(id)} />, options);
export const openPeople = (id: number | string, options: OpenOptions = {}) => open(<PeopleScreen id={String(id)} />, options);
export const openSecurity = (options: OpenOptions = {}) => open(<SecurityBoardScreen />, options);
export const openRollCall = (id: number | string, options: OpenOptions = {}) => open(<RollCallScreen id={String(id)} />, options);
