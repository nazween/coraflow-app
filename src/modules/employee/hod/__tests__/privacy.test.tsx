/**
 * What the head-of-department screens keep to themselves: screenshots are blocked while any of them is shown (one key per
 * mounted screen, so closing one never lets capture through under another), and none of their queries is written to disk.
 */
import fs from 'node:fs';
import path from 'node:path';

import { useEffect, useState } from 'react';
import { dehydrate } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react-native';

import { createRegistry } from '@/lib/modules';
import { resetNetMonitor } from '@/lib/net';
import { createPersister } from '@/lib/query';
import { createFakeServer, renderWithApp } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import manifest from '../../module';
import { BirthdaysScreen } from '../screens/BirthdaysScreen';
import { HodEditScreen } from '../screens/HodEditScreen';
import { HodListScreen } from '../screens/HodListScreen';
import { HodNewScreen } from '../screens/HodNewScreen';
import { HodProfileScreen } from '../screens/HodProfileScreen';
import { HOD_CAPS, birthday, installHodRoutes, person } from '../testing/fixtures';

// The real expo-screen-capture (its key set and the "re-allow when the set is empty" rule), over a fake native module, in
// place of the plain jest.fn() of jest.setup.ts. Only the native calls are faked; the hook also notes which keys it was given.
const mockNative = {
  preventScreenCapture: jest.fn(async () => undefined),
  allowScreenCapture: jest.fn(async () => undefined),
};
const mockKeys = new Set<string>();
// The getter reads mockNative when the library calls it, not when jest hoists this factory above the const.
jest.mock('expo-screen-capture/build/ExpoScreenCapture', () => ({
  __esModule: true,
  get default() {
    return mockNative;
  },
}));
jest.mock('expo-screen-capture', () => {
  const actual = jest.requireActual('expo-screen-capture');
  return {
    ...actual,
    usePreventScreenCapture: (key?: string) => {
      mockKeys.add(key ?? 'default');
      actual.usePreventScreenCapture(key);
    },
  };
});

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  mockNative.preventScreenCapture.mockClear();
  mockNative.allowScreenCapture.mockClear();
  mockKeys.clear();
});

function portal() {
  const server = createFakeServer();
  installHodRoutes(server, [person(1)], [birthday(1)]);
  return server;
}

type Shown = 'birthdays' | 'profile' | 'edit' | 'new' | null;
const controls: { show: (next: Shown) => void } = { show: () => undefined };

/** The list stays mounted while the other screens are opened and closed on top of it, as in the native stack. */
function Stack() {
  const [shown, setShown] = useState<Shown>(null);
  useEffect(() => {
    controls.show = setShown;
  }, []);
  return (
    <>
      <HodListScreen />
      {shown === 'birthdays' ? <BirthdaysScreen /> : null}
      {shown === 'profile' ? <HodProfileScreen id="501" /> : null}
      {shown === 'edit' ? <HodEditScreen id="501" /> : null}
      {shown === 'new' ? <HodNewScreen /> : null}
    </>
  );
}

async function show(next: Shown) {
  await act(async () => controls.show(next));
}

describe('screenshots stay blocked while any head-of-department screen is shown', () => {
  it('keeps them blocked under the list when the screens on top of it close, and lets them through when the module is left', async () => {
    const app = await renderWithApp(<Stack />, { session: 'hod', caps: HOD_CAPS, server: portal() });
    await screen.findByTestId('hod-list-screen');
    await waitFor(() => expect(mockNative.preventScreenCapture).toHaveBeenCalledTimes(1));

    await show('birthdays');
    await screen.findByTestId('birthdays-screen');
    await show(null);
    await show('profile');
    await screen.findByTestId('profile-name');
    await show(null);
    await show('edit');
    await screen.findByTestId('hod-edit-screen');
    await show(null);
    await show('new');
    await screen.findByTestId('hod-new-screen');
    await show(null);

    // The list is still on screen: nothing has let screenshots through.
    expect(mockNative.allowScreenCapture).not.toHaveBeenCalled();
    // Every mounted screen used a key of its own, never the shared `default`.
    const keys = [...mockKeys];
    expect(keys.length).toBeGreaterThanOrEqual(5);
    expect(keys).not.toContain('default');
    expect(keys.every((key) => key.startsWith('employee:'))).toBe(true);

    await act(async () => app.unmount());
    await act(async () => undefined);
    expect(mockNative.allowScreenCapture).toHaveBeenCalledTimes(1);
  });

  it('every screen file calls the module hook that gives each mounted screen its own key', () => {
    const screensDir = path.join(__dirname, '..', 'screens');
    const files = fs.readdirSync(screensDir).filter((name) => name.endsWith('.tsx'));
    expect(files.sort()).toEqual([
      'BirthdaysScreen.tsx',
      'HodEditScreen.tsx',
      'HodListScreen.tsx',
      'HodNewScreen.tsx',
      'HodProfileScreen.tsx',
    ]);
    for (const name of files) {
      const source = fs.readFileSync(path.join(screensDir, name), 'utf8');
      expect(source).toMatch(/useBlockScreenCapture\(\);/);
      expect(source).not.toContain('usePreventScreenCapture');
    }
  });
});

describe('nothing of the department is written to disk', () => {
  /** What the app would write to disk for this cache. */
  function persisted(client: Parameters<typeof dehydrate>[0], noPersistModules: Iterable<string>) {
    const persistence = createPersister({ getUserId: () => 9002, isSharedDevice: () => false, noPersistModules, storage: null });
    return dehydrate(client, persistence.dehydrateOptions).queries.map((query) => query.queryKey);
  }

  it('keeps the list, the birthdays and one person out of the dehydrated state, whether or not the module is on the no-persist list', async () => {
    const server = portal();
    const list = await renderWithApp(<HodListScreen />, { session: 'hod', caps: HOD_CAPS, server, manifests: [manifest] });
    await screen.findByTestId('employee-row-501');
    await waitFor(() => expect(list.client.getQueryCache().find({ queryKey: ['employee', 'hod', 'birthdays'] })?.state.status).toBe('success'));
    await list.unmount();

    const profile = await renderWithApp(<HodProfileScreen id="501" />, { session: 'hod', caps: HOD_CAPS, server, manifests: [manifest] });
    await screen.findByTestId('profile-name');

    // The cache does hold the head-of-department queries ...
    const held = profile.client.getQueryCache().findAll({ queryKey: ['employee', 'hod'] });
    expect(held.map((query) => query.queryKey[2])).toEqual(expect.arrayContaining(['detail']));
    // ... and each of them says it stays off the disk itself, so the module's own flag is not the only thing keeping it there.
    expect(held.every((query) => query.meta?.persist === false)).toBe(true);
    // None of them reaches the dehydrated state. (A query of another module is written, so the filter is not simply switched off.)
    profile.client.setQueryData(['feed', 'list'], { data: [], meta: {} });
    const ours = (keys: readonly (readonly unknown[])[]) => keys.filter((key) => key[0] === 'feed' || key[0] === 'employee');
    expect(ours(persisted(profile.client, []))).toEqual([['feed', 'list']]);
    expect(ours(persisted(profile.client, createRegistry([manifest]).noPersistModules()))).toEqual([['feed', 'list']]);
  });

  it('keeps the list and the birthdays out of it too', async () => {
    const app = await renderWithApp(<HodListScreen />, { session: 'hod', caps: HOD_CAPS, server: portal(), manifests: [manifest] });
    await screen.findByTestId('employee-row-501');
    await waitFor(() => expect(app.client.getQueryCache().findAll({ queryKey: ['employee', 'hod', 'list'] }).length).toBeGreaterThan(0));
    await waitFor(() => expect(app.client.getQueryCache().find({ queryKey: ['employee', 'hod', 'birthdays'] })?.state.status).toBe('success'));
    expect(persisted(app.client, []).filter((key) => key[0] === 'employee')).toEqual([]);
  });

  it('refreshes under the module notice: every head-of-department key is under the one the manifest returns', () => {
    const registry = createRegistry([manifest]);
    const noticeKeys = registry.noticeKeys({ module: 'employee', entity: 'person', id: 501, action: 'updated', version: 7 });
    expect(noticeKeys).toContainEqual(['employee', 'hod']);
  });
});
