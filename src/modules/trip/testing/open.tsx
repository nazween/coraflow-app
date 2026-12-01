/**
 * Opens a trip screen through the test harness against the stand-in portal. Tests only.
 */
import React from 'react';

import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import { ParticipantsScreen } from '../screens/ParticipantsScreen';
import { TripDetailScreen } from '../screens/TripDetailScreen';
import { UpcomingScreen } from '../screens/UpcomingScreen';
import { testManifest } from './manifest';
import { CAPS, createPortal, installTripRoutes, type Portal, type WireDetail } from './portal';

export interface OpenOptions {
  /** The trips the stand-in portal serves. */
  trips?: WireDetail[];
  /** A server of the test's own; the trip routes are added to it unless `routes` is false. */
  server?: FakeServer;
  /** False when the test installs the routes itself. */
  routes?: boolean;
  caps?: string[];
  session?: RoleName;
  client?: AppOptions['client'];
  /** What `GET /settings/app` says: switch the relay on for a realtime test. */
  settings?: AppOptions['settings'];
  /** `Math.random` answers 0, so the realtime spread window collapses to nothing. */
  noJitter?: boolean;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: Portal;
}

async function open(screen: React.ReactElement, options: OpenOptions): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  const portal = createPortal(options.trips ?? []);
  if (options.routes !== false) installTripRoutes(server, portal);
  const app = await renderWithApp(screen, {
    session: options.session ?? 'employee',
    caps: options.caps ?? CAPS,
    server,
    manifests: [testManifest],
    client: options.client,
    settings: options.settings,
    noJitter: options.noJitter,
  });
  return { app, server, portal };
}

export const openUpcoming = (options: OpenOptions = {}) => open(<UpcomingScreen />, options);
export const openDetail = (id: number | string, options: OpenOptions = {}) => open(<TripDetailScreen id={String(id)} />, options);
export const openParticipants = (id: number | string, options: OpenOptions = {}) => open(<ParticipantsScreen id={String(id)} />, options);
