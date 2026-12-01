/**
 * The Appearance row of the Me tab and its sheet through the harness (X-APP-01): the row and its value, the three choices as a
 * checked list, the switch of the whole app at once, the choice kept on the phone through sign-out and "End shift", System again,
 * and what a screen reader hears.
 */
import * as LocalAuthentication from 'expo-local-authentication';
import { AccessibilityInfo, Appearance, Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { kv, wipeUserData } from '@/lib/storage';
import { createFakeServer, renderWithApp, type RoleName } from '@/testing';
import { APPEARANCE_KEY, getAppearance, resetAppearanceForTests, useColorSchemeName } from '@/ui/theme';

import { installProfileRoutes } from '../components/portal.testing';
import manifest from '../module';
import { MeScreen } from '../screens/MeScreen';

/** Shows the scheme the ThemeProvider gives to every child, so a test can see the whole app switch. */
function SchemeProbe() {
  return <Text testID="scheme-probe">{useColorSchemeName()}</Text>;
}

let phone: jest.SpyInstance;

async function openMe(who: RoleName = 'employee', caps?: string[]) {
  const server = createFakeServer();
  installProfileRoutes(server);
  const app = await renderWithApp(
    <>
      <MeScreen />
      <SchemeProbe />
    </>,
    { session: who, caps, server, manifests: [manifest] },
  );
  await screen.findByTestId('appearance-row');
  return app;
}

/** The page behind an open sheet is hidden from screen readers, so these look at it anyway. */
const behind = { includeHiddenElements: true } as const;
const scheme = () => screen.getByTestId('scheme-probe', behind).props.children as string;

async function openSheet() {
  await fireEvent.press(screen.getByTestId('appearance-row'));
  return screen.findByTestId('appearance-options');
}

beforeEach(() => {
  resetNetMonitor();
  resetAppearanceForTests();
  phone = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  (LocalAuthentication.hasHardwareAsync as jest.Mock).mockImplementation(async () => true);
  (LocalAuthentication.isEnrolledAsync as jest.Mock).mockImplementation(async () => true);
});

describe('the row', () => {
  it('is in "On this phone", says System until a choice is made, and the app follows the phone', async () => {
    await openMe();
    const card = within(screen.getByTestId('phone-settings'));
    expect(screen.getByRole('header', { name: 'On this phone' })).toBeTruthy();
    expect(card.getByText('Appearance')).toBeTruthy();
    expect(card.getByText('System')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Appearance, System' })).toBeTruthy();
    expect(getAppearance()).toBe('system');
    expect(scheme()).toBe('light');
    expect(phone).not.toHaveBeenCalled();
  });

  it('is there on a shared phone too (it belongs to the phone), without a Face ID row', async () => {
    await openMe('security', ['me.biometric', 'profile.access', 'profile.edit']);
    expect(screen.getByTestId('appearance-row')).toBeTruthy();
    expect(screen.queryByText('Face ID unlock')).toBeNull();
  });

  it('shares its card with Face ID unlock where that exists', async () => {
    await openMe('employee', ['me.biometric', 'profile.access', 'profile.edit']);
    const card = within(screen.getByTestId('phone-settings'));
    expect(await card.findByRole('switch', { name: 'Face ID unlock' })).toBeTruthy();
    expect(card.getByText('Appearance')).toBeTruthy();
  });
});

describe('the sheet', () => {
  it('opens with the hint and three choices as a checked list, System checked', async () => {
    await openMe();
    await openSheet();

    expect(screen.getByText("System follows your iPhone's setting")).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Appearance, System', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Appearance, Light', checked: false })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Appearance, Dark', checked: false })).toBeTruthy();
    expect(screen.getByTestId('appearance-group').props).toMatchObject({ accessibilityRole: 'radiogroup', accessibilityLabel: 'Appearance' });
  });

  it('every choice is a pressable row of at least 44 pt', async () => {
    await openMe();
    await openSheet();
    for (const value of ['system', 'light', 'dark']) {
      const style = screen.getByTestId(`appearance-option-${value}`).props.style;
      const flat = Object.assign({}, ...[style].flat(3).filter((part) => part && typeof part === 'object'));
      expect(flat.minHeight).toBeGreaterThanOrEqual(44);
    }
  });

  it('Dark switches the whole app at once, tells the phone, and the row says Dark', async () => {
    await openMe();
    await openSheet();
    await fireEvent.press(screen.getByRole('radio', { name: 'Appearance, Dark' }));

    expect(scheme()).toBe('dark');
    expect(phone).toHaveBeenLastCalledWith('dark');
    expect(screen.getByRole('radio', { name: 'Appearance, Dark', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Appearance, System', checked: false })).toBeTruthy();
    // The sheet stays open, so the person sees the change and can try another choice; the row under it already says Dark.
    expect(screen.getByRole('button', { name: 'Appearance, Dark', ...behind })).toBeTruthy();
    await waitFor(async () => expect(await kv.get(APPEARANCE_KEY)).toBe('dark'));
  });

  it('Light after Dark switches back, and System again clears the override and the stored choice', async () => {
    await openMe();
    await openSheet();
    await fireEvent.press(screen.getByRole('radio', { name: 'Appearance, Dark' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Appearance, Light' }));
    expect(scheme()).toBe('light');
    expect(phone).toHaveBeenLastCalledWith('light');
    await waitFor(async () => expect(await kv.get(APPEARANCE_KEY)).toBe('light'));

    await fireEvent.press(screen.getByRole('radio', { name: 'Appearance, System' }));
    expect(phone).toHaveBeenLastCalledWith('unspecified');
    expect(getAppearance()).toBe('system');
    expect(screen.getByRole('button', { name: 'Appearance, System', ...behind })).toBeTruthy();
    await waitFor(async () => expect(await kv.get(APPEARANCE_KEY)).toBeNull());
  });

  it('pressing the choice already in force does nothing', async () => {
    await openMe();
    await openSheet();
    await fireEvent.press(screen.getByRole('radio', { name: 'Appearance, System' }));
    expect(phone).not.toHaveBeenCalled();
    expect(await kv.get(APPEARANCE_KEY)).toBeNull();
  });

  it('is announced for a screen reader: "Appearance, Dark, selected"', async () => {
    await openMe();
    await openSheet();
    await fireEvent.press(screen.getByRole('radio', { name: 'Appearance, Dark' }));
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Appearance, Dark, selected');
  });

  it('says so when the phone cannot store the choice, and still applies it', async () => {
    await openMe();
    await openSheet();
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    await fireEvent.press(screen.getByRole('radio', { name: 'Appearance, Dark' }));
    expect(await screen.findByText("Couldn't remember that on this phone. It lasts until you close the app.", behind)).toBeTruthy();
    expect(scheme()).toBe('dark');
  });
});

describe('the choice belongs to the phone', () => {
  it('survives sign-out and the shared-phone wipe, and is not sent to the server', async () => {
    const app = await openMe();
    await openSheet();
    await fireEvent.press(screen.getByRole('radio', { name: 'Appearance, Dark' }));
    await waitFor(async () => expect(await kv.get(APPEARANCE_KEY)).toBe('dark'));

    await act(async () => {
      await wipeUserData({ keepDeviceSecrets: false });
    });
    expect(await kv.get(APPEARANCE_KEY)).toBe('dark');
    expect(getAppearance()).toBe('dark');

    const sent = app.server.requests().filter((request) => JSON.stringify([request.path, request.query, request.body]).toLowerCase().includes('appearance'));
    expect(sent).toEqual([]);
  });
});
