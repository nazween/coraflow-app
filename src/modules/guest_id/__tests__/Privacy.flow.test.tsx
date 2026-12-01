/**
 * Guest ID treats every byte as private (acceptance 7): screenshots are blocked, a cover hides the screen while the app is not
 * active, every guest query has gcTime 0 and meta.persist false, and the answers are removed from memory when the screen goes.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { createPersister } from '@/lib/query';
import { secure } from '@/lib/storage';
import { createFakeServer, renderWithApp } from '@/testing';

import { DATA_ROOT } from '../keys';
import { GateScreen } from '../screens/GateScreen';
import { SECRET, installGuestIdRoutes, type GuestPortal } from '../testing/portal';

const CAPS = ['guest_id.access', 'guest_id.menu'];

async function open(overrides: Partial<GuestPortal> = {}) {
  const server = createFakeServer();
  const portal = installGuestIdRoutes(server, { status: 'approved', ...overrides });
  await secure.set('guestIdDevice.TEST0001', SECRET);
  const app = await renderWithApp(<GateScreen />, { session: 'admin', caps: CAPS, server });
  await screen.findByTestId('guest-row-room:101');
  return { app, server, portal };
}

const blockedKeys = () => (usePreventScreenCapture as jest.Mock).mock.calls.map(([key]) => key as string);
const guestQueries = (app: { client: { getQueryCache(): { getAll(): { queryKey: readonly unknown[] }[] } } }) =>
  app.client.getQueryCache().getAll().filter((query) => query.queryKey[0] === 'guest_id');

describe('screenshots', () => {
  it('are blocked while the guests are shown, and again by the guest sheet, each with a key of its own', async () => {
    await open();
    const onList = new Set(blockedKeys());
    expect(onList.size).toBeGreaterThanOrEqual(1);
    expect([...onList].every((key) => key.startsWith('guest_id:'))).toBe(true);

    await fireEvent.press(await screen.findByTestId('guest-row-room:101'));
    await screen.findByTestId('guest-sheet');

    const withSheet = new Set(blockedKeys());
    expect(withSheet.size).toBeGreaterThan(onList.size);
    expect(withSheet.has('default')).toBe(false);
  });

  it('are blocked on the registration and waiting screens too, because the gate blocks them for every state', async () => {
    const server = createFakeServer();
    installGuestIdRoutes(server, { status: 'none' });
    await renderWithApp(<GateScreen />, { session: 'admin', caps: CAPS, server });
    await screen.findByText('Register this phone');

    expect(blockedKeys().length).toBeGreaterThanOrEqual(1);
    expect(blockedKeys().every((key) => key.startsWith('guest_id:'))).toBe(true);
  });
});

describe('the cover', () => {
  it('hides the screen while the app is not active and shows it again when it is', async () => {
    const { app } = await open();
    expect(screen.queryByTestId('guest-id-cover')).toBeNull();

    await app.appState.set('inactive');
    expect(await screen.findByTestId('guest-id-cover')).toBeTruthy();
    expect(screen.getByText('Guest ID is hidden')).toBeTruthy();

    await app.appState.set('active');
    await waitFor(() => expect(screen.queryByTestId('guest-id-cover')).toBeNull());

    await app.appState.set('background');
    expect(await screen.findByTestId('guest-id-cover')).toBeTruthy();
  });

  it('also covers an open guest sheet, which the app draws above the screen', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByTestId('guest-row-room:101'));
    await screen.findByTestId('guest-sheet');
    expect(screen.queryByTestId('guest-sheet-cover')).toBeNull();

    await app.appState.set('inactive');

    expect(await screen.findByTestId('guest-sheet-cover')).toBeTruthy();
  });

  it("gives the open sheet a neutral header while the app is not active: no room number, no nationality", async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByTestId('guest-row-room:101'));
    await screen.findByTestId('guest-sheet');
    expect(screen.getByText('Room 101')).toBeTruthy();
    expect(screen.getByText(/^DE · VIP/)).toBeTruthy();

    await app.appState.set('inactive');
    await screen.findByTestId('guest-sheet-cover');

    expect(screen.queryByText('Room 101')).toBeNull();
    expect(screen.queryByText(/^DE · VIP/)).toBeNull();
    expect(screen.queryByText(/^DE/)).toBeNull();

    await app.appState.set('active');
    expect(await screen.findByText('Room 101')).toBeTruthy();
  });
});

describe('the guest answers in memory and on disk', () => {
  it('every guest query has gcTime 0 and meta.persist false, and the persister refuses them', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByTestId('guest-row-room:101'));
    await waitFor(() => expect(guestQueries(app).length).toBeGreaterThanOrEqual(4));

    const persistence = createPersister({ getUserId: () => 9001, isSharedDevice: () => false, noPersistModules: [], storage: null });
    const queries = app.client.getQueryCache().getAll().filter((query) => query.queryKey[0] === 'guest_id');
    const names = queries.map((query) => query.queryKey.slice(1).join('/'));
    expect(names).toEqual(expect.arrayContaining(['device', 'data/guests/' + queries.find((q) => q.queryKey[2] === 'guests')?.queryKey[3], 'data/photos']));

    for (const query of queries) {
      expect(query.options.gcTime).toBe(0);
      expect(query.meta).toMatchObject({ persist: false });
      expect(persistence.isPersistable(query.queryKey, query.meta)).toBe(false);
    }
  });

  it('are removed from the cache when the screen unmounts', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByTestId('guest-row-room:101'));
    await waitFor(() => expect(app.client.getQueryCache().findAll({ queryKey: [...DATA_ROOT] }).length).toBeGreaterThanOrEqual(3));

    await act(async () => app.unmount());

    await waitFor(() => expect(guestQueries(app)).toEqual([]));
  });

  it('are removed when the screen is left for another state of the gate, while the gate stays on screen', async () => {
    const { app, portal } = await open();
    expect(app.client.getQueryCache().findAll({ queryKey: [...DATA_ROOT] }).length).toBeGreaterThanOrEqual(2);

    portal.status = 'revoked';
    await fireEvent.press(screen.getByRole('button', { name: 'Next day' }));
    await screen.findByText('This phone no longer has access');

    await waitFor(() => expect(app.client.getQueryCache().findAll({ queryKey: [...DATA_ROOT] })).toEqual([]));
  });

  it('keeps a stepped-from day out of memory: only the day on screen is cached', async () => {
    const { app } = await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Next day' }));
    await screen.findByTestId('guest-row-room:101');

    await waitFor(() => {
      const days = app.client
        .getQueryCache()
        .findAll({ queryKey: [...DATA_ROOT, 'guests'] })
        .map((query) => query.queryKey[3]);
      expect(days).toHaveLength(1);
    });
  });

  it('is never written to AsyncStorage', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByTestId('guest-row-room:101'));
    await screen.findByTestId('guest-sheet');
    await app.flush();
    await new Promise((resolve) => setTimeout(resolve, 1200));

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const storage = require('@react-native-async-storage/async-storage').default as { getAllKeys(): Promise<string[]>; multiGet(keys: string[]): Promise<[string, string | null][]> };
    const keys = await storage.getAllKeys();
    const rows = await storage.multiGet(keys);
    for (const [, value] of rows) {
      expect(value ?? '').not.toContain('Test Alpha');
      expect(value ?? '').not.toContain('test-alpha.jpg');
      expect(value ?? '').not.toContain(SECRET);
    }
  });
});
