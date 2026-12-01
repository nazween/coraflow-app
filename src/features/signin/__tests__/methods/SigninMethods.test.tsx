import React from 'react';
import { AccessibilityInfo, Appearance, AppState, Platform, useColorScheme } from 'react-native';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { getAppSettings, useIsSharedDevice } from '@/lib/auth';
import { flat, renderThemed } from '@/ui/primitives/testing';
import { darkColors, resetAppearanceForTests, setAppearance } from '@/ui/theme';

import { METRICS } from '../../brand';
import { signInWithApple } from '../../methods/apple';
import { signInWithGoogle } from '../../methods/google';
import SigninMethodsDefault, {
  APPLE_LOGO_RATIO,
  APPLE_LOGO_SIZE,
  APPLE_LOOKS,
  METHOD_BUTTON_SIZE,
  METHOD_GAP,
  PLAIN_LOOK,
  SigninMethods,
} from '../../methods';
import { signInWithPasskey } from '../../methods/passkey';
import type { SigninOutcome } from '../../methods/request';
import { RETRY_MS, resetSigninSwitchesForTests } from '../../methods/settings';
import { isAppleAvailable, isPasskeySupported } from '../../methods/support';

jest.mock('@/lib/auth', () => ({
  useIsSharedDevice: jest.fn(() => false),
  getAppSettings: jest.fn(),
}));
// The SF Symbol is drawn by a native view: a plain View that keeps the props the button gave it stands in for it.
jest.mock('expo-symbols', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const React = require('react');
  const { View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    SymbolView: (props: Record<string, unknown>) => React.createElement(View, { testID: 'mock-symbol', ...props }),
  };
});
// The phone's own scheme, which a test can switch (the same mock the theme's tests use).
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn(() => 'light') }));
jest.mock('../../methods/support', () => ({
  isPasskeySupported: jest.fn(async () => true),
  isAppleAvailable: jest.fn(async () => true),
}));
jest.mock('../../methods/passkey', () => ({ signInWithPasskey: jest.fn() }));
jest.mock('../../methods/google', () => ({ signInWithGoogle: jest.fn() }));
jest.mock('../../methods/apple', () => ({ signInWithApple: jest.fn() }));

const mockShared = useIsSharedDevice as jest.Mock;
const mockSettings = getAppSettings as jest.Mock;
const mockPasskeySupported = isPasskeySupported as jest.Mock;
const mockAppleAvailable = isAppleAvailable as jest.Mock;
const mockPasskey = signInWithPasskey as jest.Mock;
const mockGoogle = signInWithGoogle as jest.Mock;
const mockApple = signInWithApple as jest.Mock;
const systemScheme = useColorScheme as unknown as jest.Mock;

const ALL = { passkey: true, google: true, apple: true };
const NONE = { passkey: false, google: false, apple: false };

const RESULT = {
  user: { id: 7, staff_id: 'TEST0001', name: 'Test Person', role: 'Employee', department: null, position: null, avatar_url: '' },
  forced: null,
  sharedDevice: false,
  method: 'passkey' as const,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** The component, rendered and settled (the phone checks are asynchronous). */
async function show(props: React.ComponentProps<typeof SigninMethods> = { signin: ALL }) {
  const view = await renderThemed(<SigninMethods {...props} />);
  await act(async () => {});
  return view;
}

const PASSKEY = 'Sign in with Passkey';
const GOOGLE = 'Sign in with Google';
const APPLE = 'Sign in with Apple';

const passkeyButton = () => screen.queryByRole('button', { name: PASSKEY });
const googleButton = () => screen.queryByRole('button', { name: GOOGLE });
const appleButton = () => screen.queryByRole('button', { name: APPLE });
/** The same buttons for a test that needs them to be there (it throws when one is missing). */
const googleNow = () => screen.getByRole('button', { name: GOOGLE });
const appleNow = () => screen.getByRole('button', { name: APPLE });
/** The labels of the buttons on screen, in order. */
const shownButtons = () => [PASSKEY, GOOGLE, APPLE].filter((label) => screen.queryByRole('button', { name: label }) !== null);
/** Apple's logo, which the test double of SymbolView draws as a View (it is hidden from a screen reader, like the real one). */
const appleLogo = () => screen.getByTestId('mock-symbol', { includeHiddenElements: true });

beforeEach(() => {
  resetSigninSwitchesForTests();
  resetAppearanceForTests();
  systemScheme.mockReturnValue('light');
  // A choice of Appearance is handed to the phone too; the tests have no phone.
  jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
  // mockReset, not only mockClear: a test that leaves a never-settling promise behind must not leak into the next one.
  [mockShared, mockSettings, mockPasskeySupported, mockAppleAvailable, mockPasskey, mockGoogle, mockApple].forEach((mock) => mock.mockReset());
  mockShared.mockReturnValue(false);
  mockPasskeySupported.mockResolvedValue(true);
  mockAppleAvailable.mockResolvedValue(true);
  mockSettings.mockResolvedValue({ signin: NONE });
});

describe('what shows', () => {
  it('is the default export too', () => {
    expect(SigninMethodsDefault).toBe(SigninMethods);
  });

  it('shows all three methods when the server has them on and the phone can run them', async () => {
    await show({ signin: ALL });
    expect(passkeyButton()).toBeTruthy();
    expect(googleButton()).toBeTruthy();
    expect(appleButton()).toBeTruthy();
  });

  it('renders nothing when every switch is off (the state until verified live)', async () => {
    await show({ signin: NONE });
    expect(screen.queryByTestId('signin-methods')).toBeNull();
    expect(screen.queryByText('or')).toBeNull();
  });

  it.each([
    ['passkey', { passkey: true, google: false, apple: false }, [true, false, false]],
    ['google', { passkey: false, google: true, apple: false }, [false, true, false]],
    ['apple', { passkey: false, google: false, apple: true }, [false, false, true]],
  ])('shows only %s when only %s is on', async (_name, signin, [passkey, google, apple]) => {
    await show({ signin });
    expect(passkeyButton() !== null).toBe(passkey);
    expect(googleButton() !== null).toBe(google);
    expect(appleButton() !== null).toBe(apple);
  });

  it('treats a switch the settings do not carry as off', async () => {
    await show({ signin: { password: true, pin: true } });
    expect(screen.queryByTestId('signin-methods')).toBeNull();
  });

  it('shows Apple only where the system offers it (never on Android)', async () => {
    mockAppleAvailable.mockResolvedValue(false);
    await show({ signin: ALL });
    expect(appleButton()).toBeNull();
    expect(googleButton()).toBeTruthy();
    expect(passkeyButton()).toBeTruthy();
  });

  it('shows the passkey button only where the phone supports passkeys', async () => {
    mockPasskeySupported.mockResolvedValue(false);
    await show({ signin: ALL });
    expect(passkeyButton()).toBeNull();
    expect(googleButton()).toBeTruthy();
    expect(appleButton()).toBeTruthy();
  });

  it('does not ask the phone about a method the server has off', async () => {
    await show({ signin: { passkey: false, google: true, apple: false } });
    expect(mockPasskeySupported).not.toHaveBeenCalled();
    expect(mockAppleAvailable).not.toHaveBeenCalled();
  });

  it('renders nothing on a phone in shared mode, whatever the switches say', async () => {
    mockShared.mockReturnValue(true);
    await show({ signin: ALL });
    expect(screen.queryByTestId('signin-methods')).toBeNull();
    expect(passkeyButton()).toBeNull();
    expect(googleButton()).toBeNull();
    expect(appleButton()).toBeNull();
  });

  it('renders nothing while the phone checks are still running', async () => {
    mockPasskeySupported.mockReturnValue(new Promise(() => undefined));
    await show({ signin: { passkey: true, google: false, apple: false } });
    expect(screen.queryByTestId('signin-methods')).toBeNull();
  });
});

describe('without a signin prop it reads the server switches itself', () => {
  it('shows the methods the public settings switch on', async () => {
    mockSettings.mockResolvedValue({ signin: { password: true, pin: true, passkey: false, google: true, apple: false } });
    await show({});
    expect(mockSettings).toHaveBeenCalledTimes(1);
    expect(googleButton()).toBeTruthy();
    expect(passkeyButton()).toBeNull();
    expect(appleButton()).toBeNull();
  });

  it('shows nothing when the settings cannot be read', async () => {
    mockSettings.mockRejectedValue(new Error('offline'));
    await show({});
    expect(screen.queryByTestId('signin-methods')).toBeNull();
  });

  it('asks again after a while when the read failed, and shows the methods once it works', async () => {
    jest.useFakeTimers();
    try {
      mockSettings.mockRejectedValueOnce(new Error('offline'));
      mockSettings.mockResolvedValue({ signin: { password: true, pin: true, passkey: false, google: true, apple: false } });
      await show({});
      expect(screen.queryByTestId('signin-methods')).toBeNull();

      await act(async () => {
        jest.advanceTimersByTime(RETRY_MS);
      });
      await act(async () => {});
      expect(mockSettings).toHaveBeenCalledTimes(2);
      expect(googleButton()).toBeTruthy();

      // Once it has worked it stops asking.
      await act(async () => {
        jest.advanceTimersByTime(RETRY_MS * 3);
      });
      expect(mockSettings).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('asks again at once when the app comes back to the foreground after a failed read', async () => {
    const listeners: ((state: string) => void)[] = [];
    // Once, and never restored: React Native's Jest setup already makes this a mock, and restoring a spy on a mock
    // would strip its own implementation for the tests that follow.
    jest.spyOn(AppState, 'addEventListener').mockImplementationOnce((_type, listener) => {
      listeners.push(listener as (state: string) => void);
      return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
    mockSettings.mockRejectedValueOnce(new Error('offline'));
    mockSettings.mockResolvedValue({ signin: { password: true, pin: true, passkey: false, google: true, apple: false } });
    await show({});
    expect(screen.queryByTestId('signin-methods')).toBeNull();

    await act(async () => {
      listeners.forEach((listener) => listener('active'));
    });
    await act(async () => {});
    expect(mockSettings).toHaveBeenCalledTimes(2);
    expect(googleButton()).toBeTruthy();

    // A later return to the foreground does not ask again: the answer is in hand.
    await act(async () => {
      listeners.forEach((listener) => listener('active'));
    });
    expect(mockSettings).toHaveBeenCalledTimes(2);
  });

  it('does not ask again after a successful read', async () => {
    jest.useFakeTimers();
    try {
      mockSettings.mockResolvedValue({ signin: { password: true, pin: true, passkey: false, google: true, apple: false } });
      await show({});
      await act(async () => {
        jest.advanceTimersByTime(RETRY_MS * 2);
      });
      expect(mockSettings).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows nothing while the settings are on their way', async () => {
    mockSettings.mockReturnValue(new Promise(() => undefined));
    await show({});
    expect(screen.queryByTestId('signin-methods')).toBeNull();
  });

  it('keeps the answer for a while, so a second sign-in screen does not ask again', async () => {
    mockSettings.mockResolvedValue({ signin: { password: true, pin: true, passkey: false, google: true, apple: false } });
    const first = await show({});
    await first.unmount();
    await show({});
    expect(mockSettings).toHaveBeenCalledTimes(1);
    expect(googleButton()).toBeTruthy();
  });

  it('does not ask when the screen passes the switches', async () => {
    await show({ signin: ALL });
    expect(mockSettings).not.toHaveBeenCalled();
  });
});

describe('how the buttons look', () => {
  const sizeOf = (button: ReturnType<typeof passkeyButton>) => {
    const { width, height, borderRadius, borderWidth } = flat(button?.props.style);
    return { width, height, borderRadius, borderWidth };
  };

  it('is a row of three logo-only buttons that are equal in width, height, corner radius and outline', async () => {
    await show();
    const passkey = sizeOf(passkeyButton());
    expect(passkey).toEqual({ width: METHOD_BUTTON_SIZE, height: METHOD_BUTTON_SIZE, borderRadius: 12, borderWidth: 1 });
    expect(sizeOf(googleButton())).toEqual(passkey);
    expect(sizeOf(appleButton())).toEqual(passkey);
  });

  it('prints no word on a button, so there is nothing left to wrap at the largest text size', async () => {
    await show();
    const row = screen.getByTestId('signin-methods-row');
    expect(within(row).queryAllByText(/./, { includeHiddenElements: true })).toEqual([]);
    for (const name of ['Passkey', 'Google', 'Apple']) expect(screen.queryByText(name, { includeHiddenElements: true })).toBeNull();
  });

  it('labels the buttons for a screen reader: Sign in with Passkey, Google and Apple', async () => {
    await show();
    expect(passkeyButton()?.props.accessibilityLabel).toBe('Sign in with Passkey');
    expect(googleButton()?.props.accessibilityLabel).toBe('Sign in with Google');
    expect(appleButton()?.props.accessibilityLabel).toBe('Sign in with Apple');
    for (const button of [passkeyButton(), googleButton(), appleButton()]) {
      expect(button?.props.accessibilityRole).toBe('button');
      expect(button?.props.accessibilityState).toMatchObject({ busy: false, disabled: false });
    }
  });

  it('keeps every button at least 44 pt wide and high', async () => {
    await show();
    expect(METRICS.hit).toBe(44);
    for (const button of [passkeyButton(), googleButton(), appleButton()]) {
      const { width, height } = flat(button?.props.style);
      expect(width).toBeGreaterThanOrEqual(METRICS.hit);
      expect(height).toBeGreaterThanOrEqual(METRICS.hit);
    }
  });

  it('draws Passkey and Google white with a gray outline and dark ink', async () => {
    await show();
    for (const button of [passkeyButton(), googleButton()]) {
      expect(flat(button?.props.style)).toMatchObject({ backgroundColor: '#FFFFFF', borderColor: '#747775' });
    }
    expect(PLAIN_LOOK).toMatchObject({ fill: '#FFFFFF', edge: '#747775', ink: '#374151' });
  });

  it("draws Apple's own SF Symbol apple.logo through SymbolView, centred, at Apple's proportion of the button, with no text and no system button", async () => {
    await show();
    const apple = appleButton();
    expect(flat(apple?.props.style)).toMatchObject({ alignItems: 'center', justifyContent: 'center' });
    const logo = appleLogo();
    expect(logo.props.name).toBe('apple.logo');
    expect(logo.props.size).toBe(APPLE_LOGO_SIZE);
    expect(APPLE_LOGO_SIZE).toBe(Math.round(METHOD_BUTTON_SIZE * APPLE_LOGO_RATIO));
    // A little under half the button's height, and square: the logo is neither cropped nor padded out.
    expect(APPLE_LOGO_SIZE / METHOD_BUTTON_SIZE).toBeGreaterThan(0.4);
    expect(APPLE_LOGO_SIZE / METHOD_BUTTON_SIZE).toBeLessThan(0.5);
    expect(logo.props.type).toBe('monochrome');
    expect(logo.props.resizeMode).toBe('scaleAspectFit');
    // It is the logo only: the button's label is what a screen reader says, and the picture is out of its way.
    expect(logo.props.accessibilityElementsHidden).toBe(true);
    expect(screen.queryByTestId('mock-apple-button')).toBeNull();
  });

  it('draws Apple black with a white logo in the light scheme', async () => {
    await show();
    expect(flat(appleButton()?.props.style)).toMatchObject({ backgroundColor: '#000000', borderColor: '#000000' });
    expect(appleLogo().props.tintColor).toBe('#FFFFFF');
    expect(APPLE_LOOKS.light).toMatchObject({ fill: '#000000', ink: '#FFFFFF' });
  });

  it('draws Apple white with a black logo and a black outline in the dark scheme (the card behind it is white)', async () => {
    systemScheme.mockReturnValue('dark');
    await show();
    expect(flat(appleButton()?.props.style)).toMatchObject({ backgroundColor: '#FFFFFF', borderColor: '#000000', borderWidth: 1 });
    expect(appleLogo().props.tintColor).toBe('#000000');
    expect(APPLE_LOOKS.dark).toMatchObject({ fill: '#FFFFFF', edge: '#000000', ink: '#000000' });
  });

  it('follows the scheme the person is using, even inside the sign-in card, which holds a light theme of its own', async () => {
    // The card wraps its children in a light ThemeProvider: the theme there says "light" while the phone is in dark.
    systemScheme.mockReturnValue('dark');
    await renderThemed(<SigninMethods signin={ALL} />, { scheme: 'light' });
    await act(async () => {});
    expect(flat(appleButton()?.props.style)).toMatchObject({ backgroundColor: '#FFFFFF' });
    expect(appleLogo().props.tintColor).toBe('#000000');
  });

  it("obeys the person's Appearance choice over the phone's scheme, and changes with it", async () => {
    systemScheme.mockReturnValue('dark');
    await show();
    expect(flat(appleButton()?.props.style)).toMatchObject({ backgroundColor: '#FFFFFF' });

    await act(async () => {
      await setAppearance('light');
    });
    expect(flat(appleButton()?.props.style)).toMatchObject({ backgroundColor: '#000000' });
    expect(appleLogo().props.tintColor).toBe('#FFFFFF');

    await act(async () => {
      await setAppearance('dark');
    });
    expect(flat(appleButton()?.props.style)).toMatchObject({ backgroundColor: '#FFFFFF' });
  });

  it('keeps the fixed dark-on-white look of Passkey and Google in the dark scheme', async () => {
    systemScheme.mockReturnValue('dark');
    await renderThemed(<SigninMethods signin={ALL} />, { scheme: 'dark' });
    await act(async () => {});
    expect(flat(googleButton()?.props.style)).toMatchObject({ backgroundColor: '#FFFFFF', borderColor: '#747775' });
    expect(flat(screen.getByText('or', { includeHiddenElements: true }).props.style)).toMatchObject({ color: '#6B7280' });
    // Not the dark scheme's own colours.
    expect(darkColors.card).not.toBe('#FFFFFF');
  });

  it('shows the "or" divider above the buttons', async () => {
    await show();
    expect(screen.getByText('or', { includeHiddenElements: true })).toBeTruthy();
  });

  it('centres the row, and the three fit side by side even on a 320 pt phone', async () => {
    await show();
    expect(flat(screen.getByTestId('signin-methods-row').props.style)).toMatchObject({
      flexDirection: 'row',
      justifyContent: 'center',
      gap: METHOD_GAP,
    });
    // The card's inner width on a 320 pt phone: less the page padding and the card padding on both sides.
    const inner = 320 - 2 * METRICS.pagePadding - 2 * METRICS.cardPaddingX;
    expect(3 * METHOD_BUTTON_SIZE + 2 * METHOD_GAP).toBeLessThanOrEqual(inner);
  });

  it("keeps a gap between buttons of at least a tenth of a button's height, Apple's minimum margin", () => {
    expect(METHOD_GAP).toBeGreaterThanOrEqual(METHOD_BUTTON_SIZE / 10);
  });
});

describe('the row re-flows around the methods that are not available: no dead button is shown', () => {
  /** The remaining buttons are still equal in size, and the row still centres them. */
  const expectEqualAndCentred = () => {
    const sizes = shownButtons().map((label) => {
      const { width, height, borderRadius } = flat(screen.getByRole('button', { name: label }).props.style);
      return { width, height, borderRadius };
    });
    for (const size of sizes) expect(size).toEqual(sizes[0]);
    expect(flat(screen.getByTestId('signin-methods-row').props.style)).toMatchObject({ justifyContent: 'center' });
  };

  it('shows one button, the same size as before, when only one method is on', async () => {
    await show({ signin: { passkey: false, google: true, apple: false } });
    expect(shownButtons()).toEqual([GOOGLE]);
    expect(flat(googleButton()?.props.style)).toMatchObject({ width: METHOD_BUTTON_SIZE, height: METHOD_BUTTON_SIZE });
    expectEqualAndCentred();
  });

  it('shows two equal buttons when the phone cannot do passkeys', async () => {
    mockPasskeySupported.mockResolvedValue(false);
    await show({ signin: ALL });
    expect(shownButtons()).toEqual([GOOGLE, APPLE]);
    expectEqualAndCentred();
  });

  it('shows two equal buttons on Android, which has no Sign in with Apple', async () => {
    mockAppleAvailable.mockResolvedValue(false);
    await show({ signin: ALL });
    expect(shownButtons()).toEqual([PASSKEY, GOOGLE]);
    expectEqualAndCentred();
  });

  it('shows Passkey and Apple, equal, when only those two are on', async () => {
    await show({ signin: { passkey: true, google: false, apple: true } });
    expect(shownButtons()).toEqual([PASSKEY, APPLE]);
    expectEqualAndCentred();
  });

  it('shows the whole row when the server has switched all three on and the phone can run them', async () => {
    await show({ signin: ALL });
    expect(shownButtons()).toEqual([PASSKEY, GOOGLE, APPLE]);
    expectEqualAndCentred();
  });

  it('shows no buttons and no divider when the server has everything off', async () => {
    await show({ signin: NONE });
    expect(shownButtons()).toEqual([]);
    expect(screen.queryByText('or', { includeHiddenElements: true })).toBeNull();
  });
});

describe('pressing a method', () => {
  it('starts the passkey flow, and finishes quietly when the sign-in works', async () => {
    const onSignedIn = jest.fn();
    mockPasskey.mockResolvedValue({ status: 'signed_in', result: RESULT } satisfies SigninOutcome);
    await show({ signin: ALL, onSignedIn });

    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Passkey' }));

    await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(RESULT));
    expect(mockPasskey).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('starts the Google flow', async () => {
    mockGoogle.mockResolvedValue({ status: 'cancelled' } satisfies SigninOutcome);
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Google' }));
    await waitFor(() => expect(mockGoogle).toHaveBeenCalledTimes(1));
  });

  it('starts the Apple flow (the same run("apple") path) from the logo button, and only that flow', async () => {
    mockApple.mockResolvedValue({ status: 'cancelled' } satisfies SigninOutcome);
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Apple' }));
    await waitFor(() => expect(mockApple).toHaveBeenCalledTimes(1));
    expect(mockPasskey).not.toHaveBeenCalled();
    expect(mockGoogle).not.toHaveBeenCalled();
  });

  it('finishes quietly when the Apple sign-in works, and shows the failure sentence when it does not', async () => {
    const onSignedIn = jest.fn();
    mockApple.mockResolvedValueOnce({ status: 'signed_in', result: { ...RESULT, method: 'apple' } } satisfies SigninOutcome);
    mockApple.mockResolvedValueOnce({ status: 'failed', message: 'No staff account is linked to this Apple ID.' } satisfies SigninOutcome);
    await show({ signin: ALL, onSignedIn });

    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Apple' }));
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith({ ...RESULT, method: 'apple' }));
    expect(screen.queryByRole('alert')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Apple' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No staff account is linked to this Apple ID.');
  });

  it('is silent when the person cancels: no message, buttons usable again', async () => {
    mockPasskey.mockResolvedValue({ status: 'cancelled' } satisfies SigninOutcome);
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Passkey' }));
    await waitFor(() => expect(mockPasskey).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in with Google' }).props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('shows the one sentence of a failure under the buttons, as an alert', async () => {
    mockGoogle.mockResolvedValue({ status: 'failed', message: 'No staff account is linked to this Google address.' } satisfies SigninOutcome);
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Google' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No staff account is linked to this Google address.');
  });

  it('clears the sentence when the person tries again', async () => {
    mockGoogle.mockResolvedValueOnce({ status: 'failed', message: 'First failure.' } satisfies SigninOutcome);
    mockGoogle.mockResolvedValueOnce({ status: 'cancelled' } satisfies SigninOutcome);
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Google' }));
    await screen.findByText('First failure.');

    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Google' }));
    await waitFor(() => expect(screen.queryByText('First failure.')).toBeNull());
  });

  it('runs one method at a time: the others are disabled and the pressed one is busy', async () => {
    const pending = deferred<SigninOutcome>();
    mockGoogle.mockReturnValue(pending.promise);
    await show();

    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Google' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Sign in with Google' }).props.accessibilityState).toMatchObject({ busy: true }),
    );
    expect(screen.getByRole('button', { name: 'Sign in with Passkey' }).props.accessibilityState).toMatchObject({ disabled: true });

    // A second tap while busy starts nothing.
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Passkey' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Apple' }));
    expect(mockPasskey).not.toHaveBeenCalled();
    expect(mockApple).not.toHaveBeenCalled();
    expect(mockGoogle).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve({ status: 'cancelled' });
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Sign in with Google' }).props.accessibilityState).toMatchObject({ busy: false }),
    );
  });

  it('shows Apple as busy while its flow runs: a spinner in place of the logo, and busy for screen readers', async () => {
    const pending = deferred<SigninOutcome>();
    mockApple.mockReturnValue(pending.promise);
    await show();
    expect(appleButton()?.props.accessibilityState).toMatchObject({ busy: false, disabled: false });
    expect(within(appleNow()).queryByTestId('spinner', { includeHiddenElements: true })).toBeNull();

    await fireEvent.press(appleNow());

    await waitFor(() => expect(appleButton()?.props.accessibilityState).toMatchObject({ busy: true }));
    expect(within(appleNow()).getByTestId('spinner', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('mock-symbol', { includeHiddenElements: true })).toBeNull();
    // The button keeps its size and colours while it waits.
    expect(flat(appleButton()?.props.style)).toMatchObject({ width: METHOD_BUTTON_SIZE, height: METHOD_BUTTON_SIZE, backgroundColor: '#000000' });
    expect(googleButton()?.props.accessibilityState).toMatchObject({ disabled: true });

    await act(async () => {
      pending.resolve({ status: 'cancelled' });
    });
    await waitFor(() => expect(appleButton()?.props.accessibilityState).toMatchObject({ busy: false, disabled: false }));
    expect(within(appleNow()).queryByTestId('spinner', { includeHiddenElements: true })).toBeNull();
    expect(appleLogo()).toBeTruthy();
  });

  it('shows a spinner in place of the key or the G on a busy Passkey or Google button, in the same button', async () => {
    const pending = deferred<SigninOutcome>();
    mockGoogle.mockReturnValue(pending.promise);
    await show();
    await fireEvent.press(googleNow());
    await waitFor(() => expect(googleButton()?.props.accessibilityState).toMatchObject({ busy: true }));
    expect(within(googleNow()).getByTestId('spinner', { includeHiddenElements: true })).toBeTruthy();
    expect(flat(googleButton()?.props.style)).toMatchObject({ width: METHOD_BUTTON_SIZE, height: METHOD_BUTTON_SIZE });
    await act(async () => {
      pending.resolve({ status: 'cancelled' });
    });
  });

  it('marks the Apple button disabled and dimmed while another method runs', async () => {
    const pending = deferred<SigninOutcome>();
    mockGoogle.mockReturnValue(pending.promise);
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Google' }));
    await waitFor(() => expect(appleButton()?.props.accessibilityState).toMatchObject({ busy: false, disabled: true }));
    expect(flat(appleButton()?.props.style)).toMatchObject({ opacity: 0.55 });
    expect(within(appleNow()).queryByTestId('spinner', { includeHiddenElements: true })).toBeNull();
    await act(async () => {
      pending.resolve({ status: 'cancelled' });
    });
  });

  it('announces a failure itself only on iOS (the live region speaks it on Android)', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    const os = Platform.OS;
    try {
      mockGoogle.mockResolvedValue({ status: 'failed', message: 'Something went wrong.' } satisfies SigninOutcome);

      Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
      const first = await show();
      await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Google' }));
      await screen.findByRole('alert');
      expect(announce).toHaveBeenCalledWith('Something went wrong.');
      await first.unmount();

      announce.mockClear();
      Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
      await show();
      await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Google' }));
      await screen.findByRole('alert');
      expect(announce).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
      announce.mockRestore();
    }
  });

  it('does not start a second flow from two quick taps on the same button', async () => {
    const pending = deferred<SigninOutcome>();
    mockPasskey.mockReturnValue(pending.promise);
    await show();
    const button = screen.getByRole('button', { name: 'Sign in with Passkey' });

    await fireEvent.press(button);
    await fireEvent.press(button);

    expect(mockPasskey).toHaveBeenCalledTimes(1);
    await act(async () => {
      pending.resolve({ status: 'cancelled' });
    });
  });

  it('does not touch state after the screen has gone (the shell navigates away once signed in)', async () => {
    const pending = deferred<SigninOutcome>();
    const onSignedIn = jest.fn();
    mockPasskey.mockReturnValue(pending.promise);
    const view = await show({ signin: ALL, onSignedIn });
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Passkey' }));

    await view.unmount();
    await act(async () => {
      pending.resolve({ status: 'signed_in', result: RESULT });
    });
    expect(onSignedIn).toHaveBeenCalledWith(RESULT);
  });
});

describe("the row's order and its size at large text sizes (X-APP-05, Y-APP-04)", () => {
  const liveSwitches = { password: true, pin: true, passkey: true, google: true, apple: true };

  it('shows the "or" divider with Passkey, Google and Apple under it once the server has the three switches on, as it does now', async () => {
    mockSettings.mockResolvedValue({ signin: liveSwitches });
    await show({});
    expect(mockSettings).toHaveBeenCalledTimes(1);
    const container = screen.getByTestId('signin-methods');
    // The divider first, then the row of buttons, then the (empty) error line.
    const [divider, row] = React.Children.toArray(container.props.children) as React.ReactElement<{ testID?: string }>[];
    expect(divider.type).toBeDefined();
    expect(row.props.testID).toBe('signin-methods-row');
    expect(screen.getByText('or', { includeHiddenElements: true })).toBeTruthy();
    expect(passkeyButton()).toBeTruthy();
    expect(googleButton()).toBeTruthy();
    expect(appleButton()).toBeTruthy();
  });

  it("draws the three in the website's order: Passkey, Google, Apple", async () => {
    await show();
    const row = screen.getByTestId('signin-methods-row');
    const ids = (React.Children.toArray(row.props.children) as React.ReactElement<{ testID: string }>[]).map((button) => button.props.testID);
    expect(ids).toEqual(['signin-passkey', 'signin-google', 'signin-apple']);
  });

  it('has no text in the row at all, so the largest text size changes nothing in it', async () => {
    await show();
    const row = screen.getByTestId('signin-methods-row');
    expect(within(row).queryAllByText(/./, { includeHiddenElements: true })).toEqual([]);
  });

  it('gives every button the same fixed square size, with no size that depends on the text', async () => {
    await show();
    for (const button of [passkeyButton(), googleButton(), appleButton()]) {
      const style = flat(button?.props.style);
      expect(style).toMatchObject({ width: METHOD_BUTTON_SIZE, height: METHOD_BUTTON_SIZE });
      expect(style).not.toHaveProperty('minHeight');
      expect(style).not.toHaveProperty('flexBasis');
    }
  });
});
