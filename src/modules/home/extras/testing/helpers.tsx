/**
 * What the tests of the Admin Home extras share: the Home tab opened through the harness against the fake server, with Home, the
 * Inbox counts and (when asked) the WiFi routes answering. Tests only.
 */
import React from 'react';
import { configure } from '@testing-library/react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor, setNetMonitor } from '@/lib/net';
import { ThemeProvider } from '@/ui';
import { createFakeServer, ok, renderWithApp, type FakeServer, type RoleName } from '@/testing';
import { installWifiRoutes, type WifiPortal } from '@/modules/wifi/testing/portal';

import { forgetQuickActionState, reorderHandler } from '../quickActions';
import { resetCardRetry } from '../cardRetry';
import { QUICK_ACTIONS_PATH, REORDER_KIND, parseOrderAnswer } from '../api';
import { HomeTab } from '../HomeTab';
import { resetViewAs } from '../viewAs';

import admin from '../../__tests__/fixtures/home-admin.json';

export { admin };

type Loose = Record<string, any>;
export const clone = (value: unknown): Loose => JSON.parse(JSON.stringify(value)) as Loose;

/** The capabilities of an Admin who may preview, and the WiFi keys the tile needs. */
export const ADMIN_CAPS = ['home.access', 'home.quick_actions', 'home.view_as', 'wifi.access', 'wifi.menu'];

export const IDS = [
  'exit_pass',
  'wifi',
  'employee',
  'task',
  'city_ledger',
  'ta_mentions',
  'my_room',
  'service_charge',
  'league',
  'activity',
  'feed',
  'hk',
  'freedom_menu',
  'buggy',
  'profile',
];

// The machine runs many suites at once: give a screen that waits for the fake server room.
export function patient(): void {
  configure({ asyncUtilTimeout: 8000 });
}

/** The state of this module that outlives a test: the preview, the reorder bookkeeping, the cards being asked for. */
export function resetExtras(): void {
  resetNetMonitor();
  resetViewAs();
  forgetQuickActionState();
  resetCardRetry();
}

export interface OpenOptions {
  /** What GET /home answers, or a function of the `as` the request carried. */
  answer?: unknown | ((as: string | undefined) => unknown);
  session?: RoleName;
  caps?: string[];
  modules?: readonly string[];
  server?: FakeServer;
  /** Install the WiFi stand-in (default false). Pass its starting state. */
  wifi?: Partial<WifiPortal> | true;
  /** Routes the test adds before the screen mounts. */
  customize?: (server: FakeServer) => void;
}

/** The order the stand-in server has saved: the answer of the last PUT /me/quick-actions it accepted, or null. */
export function savedOrder(server: FakeServer): string[] | null {
  const saves = server.requests(`PUT ${QUICK_ACTIONS_PATH}`).filter((request) => request.applied && request.status >= 200 && request.status < 300);
  const last = saves[saves.length - 1];
  return last ? parseOrderAnswer((last.response as { data?: unknown } | undefined)?.data) : null;
}

/** What GET /home answers now: the test's answer, with the saved quick-action order in it, as the portal reads it from the person's row. */
export function homeAnswer(server: FakeServer, answer: unknown, as: string | undefined): unknown {
  const base = typeof answer === 'function' ? (answer as (as: string | undefined) => unknown)(as) : answer;
  const saved = savedOrder(server);
  if (!saved || typeof base !== 'object' || base === null || !('quick_actions' in base)) return base;
  const copy = clone(base);
  copy.quick_actions.order = saved;
  return copy;
}

export async function openHomeTab(options: OpenOptions = {}) {
  const server = options.server ?? createFakeServer();
  const answer = options.answer ?? admin;
  server.get('/home', (request) => {
    const as = Array.isArray(request.query.as) ? request.query.as[0] : request.query.as;
    return ok(homeAnswer(server, answer, as));
  });
  server.get('/inbox/counts', ok({ counts: {}, badge: 0, rows: [] }));
  const portal = options.wifi ? installWifiRoutes(server, options.wifi === true ? {} : options.wifi) : null;
  options.customize?.(server);

  const app = await renderWithApp(
    <ThemeProvider reduceMotion>
      <HomeTab />
    </ThemeProvider>,
    {
      session: options.session ?? 'admin',
      caps: options.caps ?? ADMIN_CAPS,
      server,
      // Home and the Inbox counts are kept off the disk: a delayed write of one test's cache must not reach the next test. The Home
      // manifest carries the real outbox handler, as the shell finds it.
      manifests: [
        fakeManifest('home', { persist: false, outbox: { [REORDER_KIND]: reorderHandler } }),
        fakeManifest('notification', { persist: false }),
        ...(options.modules ?? IDS).map((id) => fakeManifest(id)),
      ],
    },
  );
  // The one connection monitor of src/lib/net follows the harness's phone, so "offline" reaches the code that asks it.
  setNetMonitor(app.net.monitor);
  return { app, server, portal };
}

export function routerOf(app: { router: { push: jest.SpyInstance; navigate: jest.SpyInstance } | null }) {
  if (!app.router) throw new Error('expo-router is mocked wholesale');
  return app.router;
}
