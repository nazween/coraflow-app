import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import {
  getPinProfile,
  isBiometricAvailable,
  isBiometricEnabled,
  signInWithPin,
  unlockWithBiometrics,
  useIsSharedDevice,
} from '@/lib/auth';
import { renderThemed } from '@/ui/primitives/testing';
import { setHapticsEnabled } from '@/ui/theme';

import { fakeLoginResult, lockoutError, networkError, validationError } from '../../components/testing';
import { clearHandover, signinNotice } from '../../components/handover';
import { PIN_ERROR_HOLD_MS, PIN_SUBMIT_AFTER_DELETE_MS, PIN_SUBMIT_DELAY_MS, PinScreen } from '../../screens/PinScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => false) };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
}));

jest.mock('@/lib/auth', () => ({
  getPinProfile: jest.fn(),
  signInWithPin: jest.fn(),
  isBiometricEnabled: jest.fn(),
  isBiometricAvailable: jest.fn(),
  unlockWithBiometrics: jest.fn(),
  useIsSharedDevice: jest.fn(() => false),
}));

const mockProfile = getPinProfile as jest.Mock;
const mockSignInWithPin = signInWithPin as jest.Mock;
const mockBioEnabled = isBiometricEnabled as jest.Mock;
const mockBioAvailable = isBiometricAvailable as jest.Mock;
const mockUnlock = unlockWithBiometrics as jest.Mock;
const mockShared = useIsSharedDevice as jest.Mock;

const wrongPin = (triesLeft: number) =>
  validationError({ pin: ['Wrong PIN.'] }, { extra: { tries_left: triesLeft } });
const pinLocked = () =>
  validationError({}, { reason: 'pin_locked' });

const dotsLabel = (count: number) => `PIN, ${count} of 6 digits entered`;

async function show() {
  const view = await renderThemed(<PinScreen />);
  await act(async () => {});
  return view;
}

async function typePin(digits: string) {
  for (const digit of digits) {
    await fireEvent.press(screen.getByTestId(`pin-key-${digit}`));
  }
}

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

/** Types a PIN of 6 or 7 digits and waits out the pause after which the pad sends it. */
async function sendPin(digits: string) {
  await typePin(digits);
  await settle(PIN_SUBMIT_DELAY_MS);
}

beforeEach(() => {
  jest.useFakeTimers();
  setHapticsEnabled(true);
  [mockProfile, mockSignInWithPin, mockBioEnabled, mockBioAvailable, mockUnlock, mockShared].forEach((mock) => mock.mockReset());
  mockProfile.mockResolvedValue({ staffId: 'TEST0001', name: 'Test Person' });
  mockBioEnabled.mockResolvedValue(false);
  mockBioAvailable.mockResolvedValue(true);
  mockShared.mockReturnValue(false);
  Object.values(mockRouter).forEach((fn) => fn.mockClear());
  clearHandover();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('who is offered the PIN screen', () => {
  it('shows the returning person: avatar, "Welcome back", six empty dots, the keypad and "Use password instead"', async () => {
    await show();
    expect(screen.getByText('Welcome back, Test')).toBeTruthy();
    expect(screen.getByText('Enter your PIN')).toBeTruthy();
    expect(screen.getByLabelText(dotsLabel(0))).toBeTruthy();
    expect(screen.getByRole('button', { name: '5' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete last digit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use password instead' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Welcome back, Test' })).toBeTruthy();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('greets without a name when the phone only knows the staff ID', async () => {
    mockProfile.mockResolvedValue({ staffId: 'TEST0001', name: null });
    await show();
    expect(screen.getByText('Welcome back')).toBeTruthy();
  });

  it('is not offered when the phone holds no device secret for the last staff ID: it goes to the password form', async () => {
    mockProfile.mockResolvedValue(null);
    await show();
    expect(mockRouter.replace).toHaveBeenCalledWith('/(auth)/sign-in');
    expect(screen.queryByTestId('pin-key-1')).toBeNull();
  });

  it('is not offered on a shared phone, even when a secret is there', async () => {
    mockShared.mockReturnValue(true);
    await show();
    expect(mockRouter.replace).toHaveBeenCalledWith('/(auth)/sign-in');
    expect(screen.queryByTestId('pin-key-1')).toBeNull();
  });

  it('drops a half-typed PIN when the person switches to the password form, so the hidden screen sends nothing', async () => {
    await show();
    await typePin('246810');
    await fireEvent.press(screen.getByRole('button', { name: 'Use password instead' }));
    await settle(PIN_SUBMIT_DELAY_MS * 3);
    expect(mockSignInWithPin).not.toHaveBeenCalled();
    expect(screen.getByLabelText(dotsLabel(0))).toBeTruthy();
  });

  it('opens the password form with the staff ID when asked, and keeps the PIN screen under it', async () => {
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Use password instead' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/(auth)/sign-in', params: { staffId: 'TEST0001' } });
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});

describe('typing the PIN', () => {
  it('fills the dots, tells a screen reader how many, and deletes the last digit', async () => {
    await show();
    await typePin('246');
    expect(screen.getByLabelText(dotsLabel(3))).toBeTruthy();
    await fireEvent.press(screen.getByTestId('pin-key-delete'));
    expect(screen.getByLabelText(dotsLabel(2))).toBeTruthy();
    expect(mockSignInWithPin).not.toHaveBeenCalled();
  });

  it('signs in once the PIN is complete and does not navigate itself', async () => {
    mockSignInWithPin.mockResolvedValue(fakeLoginResult('pin'));
    await show();
    await sendPin('246810');
    await waitFor(() => expect(mockSignInWithPin).toHaveBeenCalledTimes(1));
    expect(mockSignInWithPin).toHaveBeenCalledWith({ staffId: 'TEST0001', pin: '246810' });
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    // The dots confirm a good PIN with the success haptic.
    await waitFor(() => expect(Haptics.notificationAsync).toHaveBeenCalledWith('success'));
  });

  it('ignores keys while the PIN is being checked', async () => {
    let finish!: (value: unknown) => void;
    mockSignInWithPin.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await show();
    await sendPin('246810');
    await typePin('1');
    expect(mockSignInWithPin).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText(dotsLabel(6))).toBeTruthy();
    await act(async () => finish(fakeLoginResult('pin')));
  });
});

describe('PINs of 6 to 8 digits', () => {
  it('waits after the sixth digit for a seventh and sends nothing before the pause is over', async () => {
    mockSignInWithPin.mockResolvedValue(fakeLoginResult('pin'));
    await show();
    await typePin('246810');
    await settle(PIN_SUBMIT_DELAY_MS - 100);
    expect(mockSignInWithPin).not.toHaveBeenCalled();
    await settle(100);
    expect(mockSignInWithPin).toHaveBeenCalledWith({ staffId: 'TEST0001', pin: '246810' });
  });

  it('does not cut a 7-digit PIN short: a seventh digit in the pause restarts the wait, and a seventh dot appears', async () => {
    mockSignInWithPin.mockResolvedValue(fakeLoginResult('pin'));
    await show();
    await typePin('246810');
    await settle(PIN_SUBMIT_DELAY_MS - 300);
    await typePin('1');
    expect(screen.getByLabelText('PIN, 7 of 7 digits entered')).toBeTruthy();

    await settle(PIN_SUBMIT_DELAY_MS - 300);
    expect(mockSignInWithPin).not.toHaveBeenCalled();
    await settle(300);
    expect(mockSignInWithPin).toHaveBeenCalledTimes(1);
    expect(mockSignInWithPin).toHaveBeenCalledWith({ staffId: 'TEST0001', pin: '2468101' });
  });

  it('sends an 8-digit PIN at once and takes no ninth digit', async () => {
    mockSignInWithPin.mockResolvedValue(fakeLoginResult('pin'));
    await show();
    await typePin('24681012');
    await waitFor(() => expect(mockSignInWithPin).toHaveBeenCalledTimes(1));
    expect(mockSignInWithPin).toHaveBeenCalledWith({ staffId: 'TEST0001', pin: '24681012' });
    await typePin('9');
    await settle(PIN_SUBMIT_DELAY_MS);
    expect(mockSignInWithPin).toHaveBeenCalledTimes(1);
  });

  it('does not send the 6-digit prefix when a typo in a longer PIN is deleted: it waits much longer after a delete', async () => {
    mockSignInWithPin.mockResolvedValue(fakeLoginResult('pin'));
    await show();
    await typePin('2468101');
    await fireEvent.press(screen.getByTestId('pin-key-delete'));
    await settle(PIN_SUBMIT_DELAY_MS + 200);
    expect(mockSignInWithPin).not.toHaveBeenCalled();

    // The right seventh digit goes in and the usual short pause sends the whole PIN.
    await typePin('3');
    await settle(PIN_SUBMIT_DELAY_MS);
    expect(mockSignInWithPin).toHaveBeenCalledTimes(1);
    expect(mockSignInWithPin).toHaveBeenCalledWith({ staffId: 'TEST0001', pin: '2468103' });
  });

  it('still sends a 6-digit PIN left after deleting a stray seventh digit, once the longer pause is over', async () => {
    mockSignInWithPin.mockResolvedValue(fakeLoginResult('pin'));
    await show();
    await typePin('2468101');
    await fireEvent.press(screen.getByTestId('pin-key-delete'));
    await settle(PIN_SUBMIT_AFTER_DELETE_MS - 100);
    expect(mockSignInWithPin).not.toHaveBeenCalled();
    await settle(100);
    expect(mockSignInWithPin).toHaveBeenCalledWith({ staffId: 'TEST0001', pin: '246810' });
  });

  it('sends nothing when digits are deleted back below six, and waits again at six', async () => {
    mockSignInWithPin.mockResolvedValue(fakeLoginResult('pin'));
    await show();
    await typePin('2468101');
    await fireEvent.press(screen.getByTestId('pin-key-delete'));
    await fireEvent.press(screen.getByTestId('pin-key-delete'));
    await settle(PIN_SUBMIT_DELAY_MS * 2);
    expect(mockSignInWithPin).not.toHaveBeenCalled();
    expect(screen.getByLabelText(dotsLabel(5))).toBeTruthy();

    await typePin('0');
    await settle(PIN_SUBMIT_DELAY_MS);
    expect(mockSignInWithPin).toHaveBeenCalledWith({ staffId: 'TEST0001', pin: '246810' });
  });

  it('does not send a PIN of five digits however long it waits', async () => {
    await show();
    await typePin('24681');
    await settle(PIN_SUBMIT_DELAY_MS * 5);
    expect(mockSignInWithPin).not.toHaveBeenCalled();
  });
});

describe('a wrong PIN, then a locked one', () => {
  it('shakes, says how many tries are left, empties the dots, and takes the next try', async () => {
    mockSignInWithPin.mockRejectedValueOnce(wrongPin(4));
    await show();
    await sendPin('135790');

    expect(await screen.findByText('Wrong PIN. 4 tries left.')).toBeTruthy();
    // The dots stay filled and red while they shake, then empty for the next try.
    expect(screen.getByLabelText(dotsLabel(6))).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('error');
    await settle(PIN_ERROR_HOLD_MS + 50);
    expect(screen.getByLabelText(dotsLabel(0))).toBeTruthy();
    expect(screen.getByText('Wrong PIN. 4 tries left.')).toBeTruthy();

    // The next digit takes the message away and starts a new PIN.
    await typePin('2');
    expect(screen.queryByText('Wrong PIN. 4 tries left.')).toBeNull();
    expect(screen.getByLabelText(dotsLabel(1))).toBeTruthy();
  });

  it('says "1 try left" in the singular', async () => {
    mockSignInWithPin.mockRejectedValueOnce(wrongPin(1));
    await show();
    await sendPin('135790');
    expect(await screen.findByText('Wrong PIN. 1 try left.')).toBeTruthy();
  });

  it('switches to the password form with the server message when the PIN is locked', async () => {
    mockSignInWithPin.mockRejectedValueOnce(wrongPin(1)).mockRejectedValueOnce(
      Object.assign(pinLocked(), { message: 'Your PIN is locked. Sign in with your password to choose a new one.' }),
    );
    await show();
    await sendPin('135790');
    await screen.findByText('Wrong PIN. 1 try left.');
    await settle(PIN_ERROR_HOLD_MS + 50);

    await sendPin('135791');
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledTimes(1));
    // The URL carries only the reason code; the server sentence is handed over in memory.
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/(auth)/sign-in',
      params: { reason: 'pin_locked', staffId: 'TEST0001' },
    });
    expect(signinNotice('pin_locked')).toBe('Your PIN is locked. Sign in with your password to choose a new one.');
  });

  it('switches to the password form with the server message when the PIN is unavailable on this phone', async () => {
    mockSignInWithPin.mockRejectedValue(
      validationError({}, { reason: 'pin_unavailable' }),
    );
    await show();
    await sendPin('135790');
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledTimes(1));
    const [target] = mockRouter.replace.mock.calls[0];
    expect(target.pathname).toBe('/(auth)/sign-in');
    expect(target.params).toEqual({ reason: 'pin_unavailable', staffId: 'TEST0001' });
    expect(signinNotice('pin_unavailable')).toEqual(expect.any(String));
  });
});

describe('other failures', () => {
  it('shows the wait from Retry-After on a lockout and lets the person start again', async () => {
    mockSignInWithPin.mockRejectedValueOnce(lockoutError(300));
    await show();
    await sendPin('135790');
    expect(await screen.findByText('Too many tries. Try again in 5 minutes.')).toBeTruthy();
    expect(screen.getByLabelText(dotsLabel(0))).toBeTruthy();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('says so when there is no connection, and the PIN can be typed again', async () => {
    mockSignInWithPin.mockRejectedValueOnce(networkError());
    await show();
    await sendPin('135790');
    expect(await screen.findByText("Can't reach CoraFlow. Check your connection and try again.")).toBeTruthy();
    expect(screen.getByLabelText(dotsLabel(0))).toBeTruthy();
    await typePin('1');
    expect(screen.getByLabelText(dotsLabel(1))).toBeTruthy();
  });

  it('announces the message to a screen reader', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    mockSignInWithPin.mockRejectedValueOnce(wrongPin(3));
    await show();
    await sendPin('135790');
    await screen.findByText('Wrong PIN. 3 tries left.');
    expect(announce).toHaveBeenCalledWith('Wrong PIN. 3 tries left.');
    expect(screen.getByTestId('pin-message').props.accessibilityRole).toBe('alert');
    announce.mockRestore();
  });
});

describe('the Face ID key', () => {
  it('is not on the pad unless the person turned the biometric lock on', async () => {
    await show();
    expect(screen.queryByTestId('pin-key-biometric')).toBeNull();
  });

  it('is not on the pad when the phone cannot do biometrics, even if the setting is on', async () => {
    mockBioEnabled.mockResolvedValue(true);
    mockBioAvailable.mockResolvedValue(false);
    await show();
    expect(screen.queryByTestId('pin-key-biometric')).toBeNull();
  });

  it('is on the pad when the biometric lock is on, asks the phone, and still asks for the PIN', async () => {
    mockBioEnabled.mockResolvedValue(true);
    mockUnlock.mockResolvedValue({ status: 'success', failures: 0, offerFallback: false });
    await show();
    const key = screen.getByTestId('pin-key-biometric');
    expect(key.props.accessibilityLabel).toBe('Use Face ID or fingerprint');

    await fireEvent.press(key);
    await waitFor(() => expect(mockUnlock).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Thanks. Now enter your PIN to sign in.')).toBeTruthy();
    // A face is not a credential the server accepts: nothing was sent and nothing changed screen.
    expect(mockSignInWithPin).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('drops a half-typed PIN when the Face ID prompt opens, so nothing is sent behind it', async () => {
    mockBioEnabled.mockResolvedValue(true);
    mockUnlock.mockReturnValue(new Promise(() => {}));
    await show();
    await typePin('246810');
    await fireEvent.press(screen.getByTestId('pin-key-biometric'));
    await settle(PIN_SUBMIT_DELAY_MS * 3);
    expect(mockSignInWithPin).not.toHaveBeenCalled();
    expect(screen.getByLabelText(dotsLabel(0))).toBeTruthy();
  });

  it('says nothing when the person closes the Face ID prompt', async () => {
    mockBioEnabled.mockResolvedValue(true);
    mockUnlock.mockResolvedValue({ status: 'cancelled', failures: 0, offerFallback: false });
    await show();
    await fireEvent.press(screen.getByTestId('pin-key-biometric'));
    await waitFor(() => expect(mockUnlock).toHaveBeenCalled());
    expect(screen.queryByTestId('pin-message')).toBeNull();
  });
});
