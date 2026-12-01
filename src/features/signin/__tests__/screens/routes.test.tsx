import React from 'react';
import { act, render, screen } from '@testing-library/react-native';

import AuthGroupLayout from '@/app/(auth)/_layout';
import ForcedPasswordRoute from '@/app/(auth)/forced-password';
import ForcedPinRoute from '@/app/(auth)/forced-pin';
import ForgotRoute from '@/app/(auth)/forgot';
import PinRoute from '@/app/(auth)/pin';
import SignInRoute from '@/app/(auth)/sign-in';
import { getPinProfile, useIsSharedDevice } from '@/lib/auth';
import { kv, stored } from '@/lib/storage';
import { renderThemed } from '@/ui/primitives/testing';

import { BRAND_GRADIENT } from '../../brand';
import { AUTH_NAVIGATION_THEME } from '../../components/AuthLayout';
import { clearHandover, handOverToPassword, SIGNIN_REASON_SENTENCES } from '../../components/handover';
import { STAFF_ID_MAX_LENGTH } from '../../schemas';
import { AuthEntryScreen } from '../../screens/AuthEntryScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => false) };
const mockStack = jest.fn((_props: { screenOptions?: Record<string, unknown>; children?: React.ReactNode }) => null);
const mockSearch = jest.fn((): Record<string, unknown> => ({}));
const mockRedirect = jest.fn((_props: { href: unknown }) => null);
// The navigation theme provider: it records the theme it was given and renders what is inside it.
const mockNavTheme = jest.fn((props: { value: { colors: Record<string, string> }; children?: React.ReactNode }) => props.children ?? null);

jest.mock('expo-router', () => {
  const Stack = Object.assign((props: { screenOptions?: Record<string, unknown>; children?: React.ReactNode }) => mockStack(props), {
    Screen: () => null,
  });
  return {
    Stack,
    Redirect: (props: { href: unknown }) => mockRedirect(props),
    useRouter: () => mockRouter,
    useLocalSearchParams: () => mockSearch(),
    // The navigator's own default theme, as the library ships it: a flat light grey page.
    DefaultTheme: {
      dark: false,
      colors: {
        primary: 'rgb(0, 122, 255)',
        background: 'rgb(242, 242, 242)',
        card: 'rgb(255, 255, 255)',
        text: 'rgb(28, 28, 30)',
        border: 'rgb(216, 216, 216)',
        notification: 'rgb(255, 59, 48)',
      },
      fonts: {},
    },
    ThemeProvider: (props: { value: { colors: Record<string, string> }; children?: React.ReactNode }) => mockNavTheme(props),
  };
});

jest.mock('@/lib/auth', () => ({
  getPinProfile: jest.fn(),
  signInWithPassword: jest.fn(),
  signInWithPin: jest.fn(),
  completeFirstLoginPassword: jest.fn(),
  chooseNewPin: jest.fn(),
  signOut: jest.fn(),
  isBiometricEnabled: jest.fn(async () => false),
  isBiometricAvailable: jest.fn(async () => false),
  unlockWithBiometrics: jest.fn(),
  useIsSharedDevice: jest.fn(() => false),
  useSession: jest.fn(() => ({ signOutReason: null })),
  clearSignOutReason: jest.fn(),
  acceptLogin: jest.fn(),
  isPhoneSharedMode: jest.fn(() => false),
}));

const mockProfile = getPinProfile as jest.Mock;
const mockShared = useIsSharedDevice as jest.Mock;

beforeEach(() => {
  mockProfile.mockReset();
  mockProfile.mockResolvedValue({ staffId: 'TEST0001', name: 'Test Person' });
  mockShared.mockReturnValue(false);
  mockSearch.mockReturnValue({});
  clearHandover();
});

describe('the (auth) layout', () => {
  beforeEach(() => {
    mockStack.mockClear();
    mockNavTheme.mockClear();
  });

  it('is a plain stack: no header, no tab bar, a fade between clear screens', async () => {
    await renderThemed(<AuthGroupLayout />);
    expect(screen.getByTestId('auth-layout')).toBeTruthy();
    const options = mockStack.mock.calls[0][0].screenOptions;
    expect(options).toMatchObject({ headerShown: false, animation: 'fade' });
    // The screens are clear: each draws its own gradient inside itself (gradient.test.tsx).
    expect(options?.contentStyle).toMatchObject({ backgroundColor: 'transparent' });
  });

  it('draws no gradient behind the stack: the native stack would paint its container over it (build 209)', async () => {
    await renderThemed(<AuthGroupLayout />);
    expect(screen.queryByTestId('brand-backdrop', { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByTestId('brand-backdrop-gradient', { includeHiddenElements: true })).toBeNull();
  });

  it.each(['light', 'dark'] as const)(
    'puts the stack in a navigation theme whose background is the first colour of the gradient, not the default grey, in the %s scheme',
    async (scheme) => {
      await renderThemed(<AuthGroupLayout />, { scheme });
      expect(mockNavTheme).toHaveBeenCalled();
      const { value } = mockNavTheme.mock.calls[0][0];
      // The native stack paints its container with this colour: the brand's coral, never rgb(242, 242, 242).
      expect(value.colors.background).toBe(BRAND_GRADIENT.colors[0]);
      expect(value.colors.background).not.toBe('rgb(242, 242, 242)');
      // The rest of the default theme is kept.
      expect(value.colors.text).toBe('rgb(28, 28, 30)');
      expect(value).toBe(AUTH_NAVIGATION_THEME);
      // The stack is inside the provider, so it reads that theme.
      expect(mockStack).toHaveBeenCalled();
    },
  );

  it('turns the swipe off on the two forced screens, which cannot be dismissed', async () => {
    await renderThemed(<AuthGroupLayout />);
    const children = React.Children.toArray(mockStack.mock.calls[0][0].children) as React.ReactElement<{
      name: string;
      options: { gestureEnabled?: boolean };
    }>[];
    const byName = Object.fromEntries(children.map((child) => [child.props.name, child.props.options]));
    expect(byName['forced-password']).toEqual({ gestureEnabled: false });
    expect(byName['forced-pin']).toEqual({ gestureEnabled: false });
  });
});

describe('the route files are thin: each renders its screen', () => {
  it('/(auth)/sign-in passes the PIN screen hand-over (reason, staffId) to the form', async () => {
    handOverToPassword('pin_locked', 'Your PIN is locked.');
    mockSearch.mockReturnValue({ reason: 'pin_locked', staffId: 'ccm9001' });
    await renderThemed(<SignInRoute />);
    expect(screen.getByTestId('signin-screen')).toBeTruthy();
    expect(screen.getByText('Your PIN is locked.')).toBeTruthy();
    expect(screen.getByLabelText('Employee ID prefix, CCM')).toBeTruthy();
    expect(screen.getByLabelText('Employee number').props.value).toBe('9001');
  });

  it('/(auth)/sign-in never shows text from the URL: a notice param is ignored', async () => {
    mockSearch.mockReturnValue({ notice: 'Your account is suspended. Call this number.' });
    await renderThemed(<SignInRoute />);
    expect(screen.queryByText('Your account is suspended. Call this number.')).toBeNull();
    expect(screen.queryByTestId('signin-notice')).toBeNull();
  });

  it('/(auth)/sign-in shows nothing for an unknown reason', async () => {
    mockSearch.mockReturnValue({ reason: 'Your account is suspended.' });
    await renderThemed(<SignInRoute />);
    expect(screen.queryByText('Your account is suspended.')).toBeNull();
    expect(screen.queryByTestId('signin-notice')).toBeNull();
  });

  it('/(auth)/sign-in shows the fixed sentence for a known reason opened from a link', async () => {
    mockSearch.mockReturnValue({ reason: 'pin_locked' });
    await renderThemed(<SignInRoute />);
    expect(screen.getByText(SIGNIN_REASON_SENTENCES.pin_locked)).toBeTruthy();
  });

  it('/(auth)/sign-in ignores a repeated parameter (an array) instead of crashing', async () => {
    mockSearch.mockReturnValue({ staffId: ['test0001', 'test0002'], reason: ['pin_locked', 'pin_locked'] });
    await renderThemed(<SignInRoute />);
    expect(screen.getByTestId('signin-screen')).toBeTruthy();
    expect(screen.getByLabelText('Employee number').props.value).toBe('');
    expect(screen.queryByTestId('signin-notice')).toBeNull();
  });

  it('/(auth)/sign-in cuts a staff ID from the URL to the longest the server takes', async () => {
    mockSearch.mockReturnValue({ staffId: 'a'.repeat(STAFF_ID_MAX_LENGTH + 40) });
    await renderThemed(<SignInRoute />);
    // Letters only, so it is an Other ID, cut to the longest the server takes.
    expect(screen.getByLabelText('Employee ID').props.value).toBe('a'.repeat(STAFF_ID_MAX_LENGTH));
  });

  it('/(auth)/pin', async () => {
    await renderThemed(<PinRoute />);
    await act(async () => {});
    expect(screen.getByTestId('pin-screen')).toBeTruthy();
    expect(screen.getByText('Welcome back, Test')).toBeTruthy();
  });

  it('/(auth)/forgot', async () => {
    await renderThemed(<ForgotRoute />);
    expect(screen.getByTestId('forgot-screen')).toBeTruthy();
  });

  it('/(auth)/forced-password', async () => {
    await renderThemed(<ForcedPasswordRoute />);
    expect(screen.getByTestId('forced-password-screen')).toBeTruthy();
  });

  it('/(auth)/forced-pin', async () => {
    await renderThemed(<ForcedPinRoute />);
    expect(screen.getByTestId('forced-pin-screen')).toBeTruthy();
  });
});

describe('the front door (AuthEntryScreen, for the shell to render)', () => {
  beforeEach(() => mockRedirect.mockClear());

  it('sends a returning person with a device secret to the PIN screen', async () => {
    await render(<AuthEntryScreen />);
    await act(async () => {});
    expect(mockRedirect).toHaveBeenCalledWith({ href: '/(auth)/pin' });
  });

  it('sends everyone else to the password form', async () => {
    mockProfile.mockResolvedValue(null);
    await render(<AuthEntryScreen />);
    await act(async () => {});
    expect(mockRedirect).toHaveBeenCalledWith({ href: '/(auth)/sign-in' });
    expect(mockRedirect).not.toHaveBeenCalledWith({ href: '/(auth)/pin' });
  });

  it('never offers the PIN on a shared phone', async () => {
    mockShared.mockReturnValue(true);
    await render(<AuthEntryScreen />);
    await act(async () => {});
    expect(mockRedirect).toHaveBeenCalledWith({ href: '/(auth)/sign-in' });
    expect(mockRedirect).not.toHaveBeenCalledWith({ href: '/(auth)/pin' });
  });

  it('forgets a person who signed in with "Remember me" unticked before it asks who to show, so no PIN screen follows', async () => {
    await stored.lastStaffId.set('CCM9001');
    await stored.lastUserName.set('Test Person');
    await stored.deviceSecret.set('CCM9001', 'device-secret');
    await kv.set('device.signin.keep', false);
    // The real phone answers from the same store.
    mockProfile.mockImplementation(async () => ((await stored.lastStaffId.get()) ? { staffId: 'CCM9001', name: 'Test Person' } : null));

    await render(<AuthEntryScreen />);
    await act(async () => {});

    expect(mockRedirect).toHaveBeenCalledWith({ href: '/(auth)/sign-in' });
    expect(mockRedirect).not.toHaveBeenCalledWith({ href: '/(auth)/pin' });
    expect(await stored.lastStaffId.get()).toBeNull();
    expect(await stored.lastUserName.get()).toBeNull();
    expect(await stored.deviceSecret.get('CCM9001')).toBeNull();
    expect(await kv.get('device.signin.keep')).toBeNull();
  });

  it('keeps a person who signed in with "Remember me" ticked: the PIN screen follows', async () => {
    await stored.lastStaffId.set('CCM9001');
    await stored.deviceSecret.set('CCM9001', 'device-secret');
    mockProfile.mockImplementation(async () => ((await stored.lastStaffId.get()) ? { staffId: 'CCM9001', name: null } : null));

    await render(<AuthEntryScreen />);
    await act(async () => {});

    expect(mockRedirect).toHaveBeenCalledWith({ href: '/(auth)/pin' });
    expect(await stored.deviceSecret.get('CCM9001')).toBe('device-secret');
  });

  it('shows only the brand gradient until the phone has answered', async () => {
    let answer!: (value: unknown) => void;
    mockProfile.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await render(<AuthEntryScreen />);
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(screen.getByTestId('brand-backdrop', { includeHiddenElements: true })).toBeTruthy();
    await act(async () => answer({ staffId: 'TEST0001', name: null }));
    expect(mockRedirect).toHaveBeenCalledWith({ href: '/(auth)/pin' });
  });
});
