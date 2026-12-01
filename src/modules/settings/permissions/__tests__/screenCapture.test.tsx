/**
 * Screenshots stay blocked while any Permissions screen is shown. expo-screen-capture keeps one set of keys and allows
 * screenshots again as soon as it is empty, so each mounted screen must use a key of its own: with the shared `default` key,
 * closing a person pushed over the list would let the list underneath be captured.
 */
import React, { useEffect, useState } from 'react';
import { act, screen } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderWithApp } from '@/testing';

import { ByFilterScreen } from '../screens/ByFilterScreen';
import { PermissionsScreen } from '../screens/PermissionsScreen';
import { PersonScreen } from '../screens/PersonScreen';
import { TemplatesScreen } from '../screens/TemplatesScreen';
import { resetPermissionSelection } from '../selection';
import { ADMIN_CAPS, installPermissionRoutes, people } from '../testing/fixtures';

// The real expo-screen-capture (its key set and the "re-allow when the set is empty" rule) over a fake native module, in
// place of the plain jest.fn() of jest.setup.ts. Only the native calls are faked; the hook also notes which keys it was given.
const mockNative = {
  preventScreenCapture: jest.fn(async () => undefined),
  allowScreenCapture: jest.fn(async () => undefined),
};
const mockKeys: string[] = [];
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
      const name = key ?? 'default';
      if (!mockKeys.includes(name)) mockKeys.push(name);
      actual.usePreventScreenCapture(key);
    },
  };
});

beforeEach(() => {
  resetNetMonitor();
  resetPermissionSelection();
  mockNative.preventScreenCapture.mockClear();
  mockNative.allowScreenCapture.mockClear();
  mockKeys.length = 0;
});

type Top = 'person' | 'templates' | 'by-filter' | null;

const controls: { setTop: (top: Top) => void } = { setTop: () => undefined };

/** The list stays mounted while other screens are pushed on top of it and closed again, as in the native stack. */
function Stack() {
  const [top, setTop] = useState<Top>(null);
  useEffect(() => {
    controls.setTop = setTop;
  }, []);
  return (
    <>
      <PermissionsScreen />
      {top === 'person' ? <PersonScreen id="601" /> : null}
      {top === 'templates' ? <TemplatesScreen /> : null}
      {top === 'by-filter' ? <ByFilterScreen /> : null}
    </>
  );
}

const show = (top: Top) => act(async () => controls.setTop(top));

describe('screenshots stay blocked while any Permissions screen is shown', () => {
  it('keeps them blocked under the list when a person, the templates or by filter close', async () => {
    const server = createFakeServer();
    installPermissionRoutes(server, { people: people(3) });
    const app = await renderWithApp(<Stack />, { session: 'admin', caps: ADMIN_CAPS, server });
    await screen.findByTestId('person-row-601');
    expect(mockNative.preventScreenCapture).toHaveBeenCalledTimes(1);

    await show('person');
    await screen.findByTestId('permissions-flags');
    await show(null);
    await show('templates');
    await screen.findByTestId('template-row-1');
    await show(null);
    await show('by-filter');
    await screen.findByTestId('by-filter-value');
    await show(null);

    // The list is still on screen: nothing has let screenshots through.
    expect(mockNative.allowScreenCapture).not.toHaveBeenCalled();
    // The list and the three pushed screens: four mounted gates, four keys of their own, never the shared `default`.
    expect(mockKeys.length).toBeGreaterThanOrEqual(4);
    expect(new Set(mockKeys).size).toBe(mockKeys.length);
    expect(mockKeys).not.toContain('default');
    expect(mockKeys.every((key) => key.startsWith('settings.permissions:'))).toBe(true);

    // Leaving the module altogether does let them through again.
    await act(async () => app.unmount());
    await act(async () => undefined);
    expect(mockNative.allowScreenCapture).toHaveBeenCalledTimes(1);
  });
});
