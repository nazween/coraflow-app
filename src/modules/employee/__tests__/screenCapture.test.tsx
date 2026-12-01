import React, { useEffect, useState } from 'react';
import { act, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderWithApp } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { DeleteEmployeeSheet } from '../screens/DeleteEmployeeSheet';
import { HrListScreen } from '../screens/HrListScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { ResetPasswordSheet } from '../screens/ResetPasswordSheet';
import { HR_CAPS, installEmployeeRoutes, person } from '../testing/fixtures';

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

type SheetName = 'reset' | 'delete' | null;

/** How the test opens and closes things: a sheet is a modal, so buttons beside it cannot be pressed while it is open. */
const controls: { setProfile: (open: boolean) => void; setSheet: (sheet: SheetName) => void } = {
  setProfile: () => undefined,
  setSheet: () => undefined,
};

/** The list stays mounted while a profile, and on it a sheet, are opened and closed on top of it, as in the native stack. */
function Stack() {
  const [profile, setProfile] = useState(false);
  const [sheet, setSheet] = useState<SheetName>(null);
  useEffect(() => {
    controls.setProfile = setProfile;
    controls.setSheet = setSheet;
  }, []);
  return (
    <>
      <HrListScreen />
      {profile ? <ProfileScreen id="501" /> : null}
      {profile && sheet === 'reset' ? (
        <ResetPasswordSheet visible onClose={() => setSheet(null)} employee={{ id: 501, name: 'Test Person 01' }} />
      ) : null}
      {profile && sheet === 'delete' ? (
        <DeleteEmployeeSheet
          visible
          onClose={() => setSheet(null)}
          onDeleted={() => setSheet(null)}
          employee={{ id: 501, name: 'Test Person 01', staff_id: 'TP9001' }}
        />
      ) : null}
    </>
  );
}

async function run(change: () => void) {
  await act(async () => change());
}

describe('screenshots stay blocked while any employee screen is shown', () => {
  it('keeps them blocked under the list when a profile and its sheets close', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    const app = await renderWithApp(<Stack />, { session: 'hrHod', caps: HR_CAPS, server });
    await screen.findByTestId('employee-list-screen');
    await waitFor(() => expect(mockNative.preventScreenCapture).toHaveBeenCalledTimes(1));

    await run(() => controls.setProfile(true));
    await screen.findByTestId('profile-name');
    await run(() => controls.setSheet('reset'));
    await screen.findByTestId('reset-password-form');
    await run(() => controls.setSheet(null));
    await run(() => controls.setSheet('delete'));
    await screen.findByTestId('delete-employee-form');
    await run(() => controls.setSheet(null));
    await run(() => controls.setProfile(false));

    // The list is still on screen: nothing has let screenshots through.
    expect(mockNative.allowScreenCapture).not.toHaveBeenCalled();
    // Every mounted screen and sheet body used a key of its own, never the shared `default`.
    const keys = [...mockKeys];
    // The list, the profile, the reset form and the delete form: four mounted instances, four keys.
    expect(keys.length).toBeGreaterThanOrEqual(4);
    expect(keys).not.toContain('default');
    expect(keys.every((key) => key.startsWith('employee:'))).toBe(true);

    // Leaving the module altogether does re-allow them.
    await act(async () => app.unmount());
    await act(async () => undefined);
    expect(mockNative.allowScreenCapture).toHaveBeenCalledTimes(1);
  });
});
