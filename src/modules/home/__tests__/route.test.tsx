/**
 * Home through the real app: the route file of the home tab, the boot gate, the real tab navigator and the shell's End
 * shift button. It proves the module fills the home tab, that the bell reaches the Inbox tab, that a real tab change makes
 * Home read again only when its answer is old, and that a shared phone keeps the End shift button on Home.
 */
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { focusManager } from '@tanstack/react-query';
import { router } from 'expo-router';

import { fakeManifest } from '@/lib/modules/testing';
import { createFakeServer, ok, renderApp } from '@/testing';

import manifest from '../module';

import admin from './fixtures/home-admin.json';
import security from './fixtures/home-security.json';

configure({ asyncUtilTimeout: 8000 });

const MODULES = ['exit_pass', 'wifi', 'employee', 'task', 'city_ledger', 'ta_mentions', 'my_room', 'service_charge', 'feed', 'hk', 'freedom_menu', 'buggy'];

// Nothing is written to disk here: a delayed write of one test's cache must not reach the next test.
const manifests = () => [
  { ...manifest, persist: false },
  fakeManifest('notification', { persist: false }),
  ...MODULES.map((id) => fakeManifest(id)),
];

function portal(answer: unknown = admin) {
  const server = createFakeServer();
  server.get('/home', ok(answer));
  server.get('/inbox/counts', ok({ counts: { 'exit_pass.pending': 14, 'wifi.device_requests': 3 }, badge: 17, rows: [] }));
  return server;
}

async function openApp(role: 'admin' | 'security', answer: unknown = admin) {
  const server = portal(answer);
  const app = await renderApp({ session: role, server, manifests: manifests() });
  await screen.findByTestId('tabs-layout');
  return { app, server };
}

const goTo = (path: string) =>
  act(async () => {
    router.navigate(path as never);
  });

afterEach(() => {
  focusManager.setFocused(undefined);
});

describe('the home tab', () => {
  it('is filled by the Home module, from its own route file, with the greeting and the sections', async () => {
    await openApp('admin');

    expect(await screen.findByTestId('home-screen')).toBeTruthy();
    expect(await screen.findByText('14 exit passes waiting')).toBeTruthy();
    expect(screen.getByText('Resort today')).toBeTruthy();
    expect(screen.queryByText('Coming in this build soon')).toBeNull();
  });

  it('is not a tile in the Apps tab: nobody holds home.menu', async () => {
    await openApp('admin');
    await screen.findByText('14 exit passes waiting');

    await goTo('/apps');

    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Home$/ })).toBeNull();
  });

  it('sends the bell to the Inbox tab', async () => {
    const { app } = await openApp('admin');
    await screen.findByText('14 exit passes waiting');

    await fireEvent.press(screen.getByRole('button', { name: /^Inbox/ }));

    await waitFor(() => expect(app.pathname()).toBe('/inbox'));
  });
});

describe('the tab gaining focus, in the real navigator', () => {
  it('reads Home again after a tab change only when its answer is more than 30 seconds old', async () => {
    const { app, server } = await openApp('admin');
    await screen.findByText('14 exit passes waiting');
    await waitFor(() => expect(server.requests('GET /home')).toHaveLength(1));

    // A quick look at another tab and back: the answer is fresh, nothing is read.
    await goTo('/feed');
    await goTo('/home');
    await app.flush();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(server.requests('GET /home')).toHaveLength(1);

    // The answer grows old while the person is elsewhere.
    await goTo('/feed');
    for (const key of [['home', 'summary'], ['notification', 'counts']]) {
      app.client.setQueryData(key, app.client.getQueryData(key), { updatedAt: Date.now() - 31_000 });
    }
    await goTo('/home');

    await waitFor(() => expect(server.requests('GET /home')).toHaveLength(2));
    expect(server.requests('GET /inbox/counts').length).toBeGreaterThanOrEqual(2);
  });
});

describe('a shared phone', () => {
  it('keeps the shell\'s End shift button on Home, and room under the last section for it', async () => {
    await openApp('security', security);

    expect(await screen.findByText('9 departures to check today')).toBeTruthy();
    expect(screen.getByTestId('end-shift-dock')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'End shift' })).toBeTruthy();
  });

  it('has no End shift button on a personal phone', async () => {
    await openApp('admin');
    await screen.findByText('14 exit passes waiting');

    expect(screen.queryByTestId('end-shift-dock')).toBeNull();
    expect(screen.queryByRole('button', { name: 'End shift' })).toBeNull();
  });
});
