import React from 'react';
import { act, screen } from '@testing-library/react-native';

import { getPinProfile } from '@/lib/auth';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { ForcedPasswordScreen } from '../../screens/ForcedPasswordScreen';
import { ForcedPinScreen } from '../../screens/ForcedPinScreen';
import { ForgotPasswordScreen } from '../../screens/ForgotPasswordScreen';
import { PinScreen } from '../../screens/PinScreen';
import { SignInScreen } from '../../screens/SignInScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
}));

jest.mock('@/lib/auth', () => ({
  getPinProfile: jest.fn(),
  signInWithPassword: jest.fn(),
  signInWithPin: jest.fn(),
  completeFirstLoginPassword: jest.fn(),
  chooseNewPin: jest.fn(),
  signOut: jest.fn(),
  isBiometricEnabled: jest.fn(async () => true),
  isBiometricAvailable: jest.fn(async () => true),
  unlockWithBiometrics: jest.fn(),
  useIsSharedDevice: jest.fn(() => false),
  useSession: jest.fn(() => ({ signOutReason: null })),
  clearSignOutReason: jest.fn(),
  acceptLogin: jest.fn(),
  isPhoneSharedMode: jest.fn(() => false),
}));

beforeEach(() => {
  (getPinProfile as jest.Mock).mockResolvedValue({ staffId: 'TEST0001', name: 'Test Person' });
});

const SCREENS: [string, React.ReactElement, string][] = [
  ['the sign-in page', <SignInScreen key="a" />, 'Welcome back'],
  ['the PIN screen', <PinScreen key="b" />, 'Welcome back, Test'],
  ['forgot password', <ForgotPasswordScreen key="c" />, 'Forgot password'],
  ['the forced password', <ForcedPasswordScreen key="d" />, 'Choose a new password'],
  ['the forced PIN', <ForcedPinScreen key="e" />, 'Choose a new PIN'],
];

describe.each(SCHEMES)('the sign-in screens in %s', (scheme) => {
  describe.each([false, true])('with Reduce Motion %s', (reduceMotion) => {
    it.each(SCREENS)('%s renders with its header', async (_name, element, header) => {
      await renderThemed(element, { scheme, reduceMotion });
      await act(async () => {});
      expect(screen.getAllByRole('header', { name: header }).length).toBeGreaterThan(0);
    });
  });

  it('with Reduce Transparency, still renders the form', async () => {
    await renderThemed(<SignInScreen />, { scheme, reduceTransparency: true });
    expect(screen.getByLabelText('Employee number')).toBeTruthy();
  });
});

const CARDS: [string, React.ReactElement, string][] = [
  ['the sign-in page', <SignInScreen key="a" />, 'signin-screen-card'],
  ['the PIN screen', <PinScreen key="b" />, 'pin-screen-card'],
  ['forgot password', <ForgotPasswordScreen key="c" />, 'forgot-screen-card'],
  ['the forced password', <ForcedPasswordScreen key="d" />, 'forced-password-screen-card'],
  ['the forced PIN', <ForcedPinScreen key="e" />, 'forced-pin-screen-card'],
];

describe('every sign-in screen is the website page: a white card with dark ink, the same in both colour schemes', () => {
  it.each(CARDS)('%s', async (_name, element, cardId) => {
    const seen: Record<string, unknown>[] = [];
    for (const scheme of ['light', 'dark'] as const) {
      const view = await renderThemed(element, { scheme });
      await act(async () => {});
      const card = screen.getByTestId(cardId);
      expect(flat(card.props.style)).toMatchObject({ backgroundColor: '#FFFFFF' });
      const header = screen.getAllByRole('header')[0];
      seen.push({ card: flat(card.props.style), title: flat(header.props.style).color });
      expect(flat(header.props.style).color).toBe('#111827');
      await view.unmount();
    }
    // Nothing about the card depends on the scheme.
    expect(seen[0]).toEqual(seen[1]);
  });

  it('the kit controls inside the card read dark on white in the dark scheme (the card holds a light theme)', async () => {
    await renderThemed(<ForcedPasswordScreen />, { scheme: 'dark' });
    await act(async () => {});
    // The kit's Field is a white box with black ink in the light theme; in the dark theme it would be the dark card colour.
    const input = screen.getByTestId('forced-current-password');
    expect(flat(input.props.style).color).toBe('#000000');
  });
});
