/**
 * Opens an event screen through the test harness against the stand-in portal. Tests only.
 */
import React from 'react';

import { createFakeServer, renderWithApp, type AppOptions, type FakeServer, type RoleName, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { EventDetailScreen } from '../screens/EventDetailScreen';
import { HistoryScreen } from '../screens/HistoryScreen';
import { ParticipantsScreen } from '../screens/ParticipantsScreen';
import { TeamsScreen } from '../screens/TeamsScreen';
import { UpcomingScreen } from '../screens/UpcomingScreen';
import { CAPS, createPortal, installEventRoutes, type Portal, type PortalEvent } from './portal';

// The app keeps the events in the saved cache, and the saved cache of one test would reach the next one. These tests are about
// what the screens do with a fresh read, so they run with the module left out of the saved cache.
const testManifest = { ...manifest, persist: false };

export interface OpenOptions {
  /** The events the stand-in portal serves. */
  events?: PortalEvent[];
  /** A server of the test's own; the event routes are added to it unless `routes` is false. */
  server?: FakeServer;
  /** False when the test installs the routes itself. */
  routes?: boolean;
  caps?: string[];
  session?: RoleName;
  client?: AppOptions['client'];
  offline?: boolean;
}

export interface Opened {
  app: ScreenHarness;
  server: FakeServer;
  portal: Portal;
}

async function open(screen: React.ReactElement, options: OpenOptions): Promise<Opened> {
  const server = options.server ?? createFakeServer();
  const portal = createPortal(options.events ?? []);
  if (options.routes !== false) installEventRoutes(server, portal);
  const app = await renderWithApp(screen, {
    session: options.session ?? 'employee',
    caps: options.caps ?? CAPS,
    server,
    manifests: [testManifest],
    client: options.client,
    offline: options.offline,
  });
  return { app, server, portal };
}

export const openUpcoming = (options: OpenOptions = {}) => open(<UpcomingScreen />, options);
export const openHistory = (options: OpenOptions = {}) => open(<HistoryScreen />, options);
export const openDetail = (id: number | null, options: OpenOptions = {}) => open(<EventDetailScreen id={id} />, options);
export const openTeams = (id: number | null, options: OpenOptions = {}) => open(<TeamsScreen id={id} />, options);
export const openParticipants = (id: number | null, options: OpenOptions = {}) => open(<ParticipantsScreen id={id} />, options);
