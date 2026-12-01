/**
 * Opens a screen of the event module through the test harness against the stand-in portal of part 2. Tests only.
 *
 * Part 2's two slots (the hub's "Manage" button and the detail's actions) are registered at every open, so a test that took them
 * away with `resetSlots()` gets them back the way the module's `register.ts` would have set them.
 */
import React from 'react';

import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import manifest from '../../module';
import { EventDetailScreen } from '../../screens/EventDetailScreen';
import { UpcomingScreen } from '../../screens/UpcomingScreen';
import { setDetailActions, setHubHeaderAction } from '../../slots';
import type { PortalEvent } from '../../testing/portal';
import { DetailActions } from '../components/DetailActions';
import { HubHeaderButtons } from '../components/HubHeaderButtons';
import { BroadcastScreen } from '../screens/BroadcastScreen';
import { EventFormScreen } from '../screens/EventFormScreen';
import { ManageScreen } from '../screens/ManageScreen';
import { MANAGER_CAPS, createManagePortal, installManageRoutes, type ManagePortal } from './portal';

// The saved cache of one test would reach the next one: these tests run with the module left out of the saved cache.
const testManifest = { ...manifest, persist: false };

export interface OpenOptions {
  /** The events the stand-in portal holds. */
  events?: PortalEvent[];
  server?: FakeServer;
  /** False when the test installs the routes itself. */
  routes?: boolean;
  /** The capabilities of the person. Default: a person who may make events. */
  caps?: string[];
  /** Default `hrHod`. */
  session?: RoleName;
  client?: AppOptions['client'];
  offline?: boolean;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: ManagePortal;
}

async function open(screen: React.ReactElement, options: OpenOptions): Promise<Opened> {
  setHubHeaderAction(HubHeaderButtons);
  setDetailActions(DetailActions);
  const server = options.server ?? createFakeServer();
  const portal = createManagePortal(options.events ?? []);
  if (options.routes !== false) installManageRoutes(server, portal);
  const app = await renderWithApp(screen, {
    session: options.session ?? 'hrHod',
    caps: options.caps ?? MANAGER_CAPS,
    server,
    manifests: [testManifest],
    client: options.client,
    offline: options.offline,
  });
  return { app, server, portal };
}

export const openManage = (options: OpenOptions = {}) => open(<ManageScreen />, options);
export const openCreate = (options: OpenOptions = {}) => open(<EventFormScreen intent="create" />, options);
export const openEdit = (id: number | null, options: OpenOptions = {}) => open(<EventFormScreen intent="edit" id={id} />, options);
export const openBroadcast = (id: number | null, options: OpenOptions = {}) => open(<BroadcastScreen id={id} />, options);
export const openDetail = (id: number | null, options: OpenOptions = {}) => open(<EventDetailScreen id={id} />, options);
export const openUpcoming = (options: OpenOptions = {}) => open(<UpcomingScreen />, options);
