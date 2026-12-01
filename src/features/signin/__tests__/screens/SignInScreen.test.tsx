import React from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ApiError } from '@/lib/api';
import { getPinProfile, signInWithPassword, signInWithPin, useIsSharedDevice, useSession } from '@/lib/auth';
import { kv, stored } from '@/lib/storage';
import { flat, renderThemed } from '@/ui/primitives/testing';
import { typeSpecs } from '@/ui/theme';

import { footerText } from '../../brand';
import { clearHandover, handOverToPassword, SIGNIN_REASON_SENTENCES } from '../../components/handover';
import { fakeLoginResult, lockoutError, networkError, validationError } from '../../components/testing';
import { SignInScreen } from '../../screens/SignInScreen';
import { setSigninMethodsComponent } from '../../slots';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => false) };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
}));

jest.mock('@/lib/auth', () => ({
  signInWithPassword: jest.fn(),
  signInWithPin: jest.fn(),
  getPinProfile: jest.fn(),
  useIsSharedDevice: jest.fn(() => false),
  useSession: jest.fn(() => ({ signOutReason: null })),
  clearSignOutReason: jest.fn(),
}));

const mockSignIn = signInWithPassword as jest.Mock;
const mockPinSignIn = signInWithPin as jest.Mock;
const mockProfile = getPinProfile as jest.Mock;
const mockShared = useIsSharedDevice as jest.Mock;
const mockSession = useSession as jest.Mock;

const PROFILE = { staffId: 'CCM9001', name: 'Test Person' };

const numberField = () => screen.getByLabelText('Employee number');
const prefixChip = (prefix = 'CCM') => screen.getByLabelText(`Employee ID prefix, ${prefix}`);
const passwordField = () => screen.getByLabelText('Password');
const submitButton = (name = 'Sign in with password') => screen.getByRole('button', { name });

async function fill(number: string, password: string) {
  await fireEvent.changeText(numberField(), number);
  await fireEvent.changeText(passwordField(), password);
}

async function choosePrefix(label: 'CCM' | 'TGI' | 'TP' | 'Other ID') {
  await fireEvent.press(screen.getByLabelText(/^Employee ID prefix, /));
  await fireEvent.press(screen.getByRole('menuitem', { name: label }));
}

async function show(props: React.ComponentProps<typeof SignInScreen> = {}, options?: Parameters<typeof renderThemed>[1]) {
  const view = await renderThemed(<SignInScreen {...props} />, options);
  await act(async () => {});
  return view;
}

beforeEach(() => {
  mockSignIn.mockReset();
  mockPinSignIn.mockReset();
  mockProfile.mockReset();
  mockProfile.mockResolvedValue(null);
  mockShared.mockReturnValue(false);
  mockSession.mockReturnValue({ signOutReason: null });
  Object.values(mockRouter).forEach((fn) => fn.mockClear());
  mockRouter.canGoBack.mockReturnValue(false);
  setSigninMethodsComponent(null);
  clearHandover();
});

describe('the page, as the website draws it', () => {
  it('has the card title, the Employee ID with its prefix chip, the Password field and the main button', async () => {
    await show();
    expect(screen.getAllByRole('header', { name: 'Welcome back' }).length).toBeGreaterThan(0);
    expect(screen.getByText('Sign in to your staff account')).toBeTruthy();
    expect(screen.getByText('Employee ID')).toBeTruthy();
    expect(prefixChip()).toBeTruthy();
    expect(numberField().props.placeholder).toBe('Number');
    expect(passwordField().props.placeholder).toBe('Enter your password');
    expect(screen.getByRole('button', { name: 'Forgot password?' })).toBeTruthy();
    expect(submitButton()).toBeTruthy();
    expect(screen.getByLabelText('Cora Cora Maldives')).toBeTruthy();
  });

  it('works with no methods slot set, and has the Password or PIN switch even on a phone that holds no PIN yet', async () => {
    await show();
    expect(screen.queryByTestId('signin-methods-test')).toBeNull();
    expect(screen.getByTestId('signin-mode')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Password sign-in' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByRole('tab', { name: 'PIN sign-in' })).toBeTruthy();
  });

  it('ends the card with the copyright line of the year', async () => {
    await show();
    expect(screen.getByText(footerText())).toBeTruthy();
    expect(footerText(new Date('2031-05-01'))).toBe('© 2031 Cora Cora Maldives. All rights reserved.');
  });

  it('draws the card in fixed dark-on-white ink in the dark scheme too', async () => {
    await show({}, { scheme: 'dark' });
    const title = screen.getByText('Welcome back');
    expect(flat(title.props.style)).toMatchObject({ color: '#111827' });
    expect(flat(screen.getByText('Sign in to your staff account').props.style)).toMatchObject({ color: '#6B7280' });
    expect(flat(screen.getByText('Employee ID').props.style)).toMatchObject({ color: '#374151' });
    expect(flat(numberField().props.style)).toMatchObject({ color: '#111827' });
    expect(flat(passwordField().props.style)).toMatchObject({ color: '#111827' });
    // The card itself is white, not the dark scheme's card colour.
    expect(flat(screen.getByTestId('signin-screen-card').props.style)).toMatchObject({ backgroundColor: '#FFFFFF' });
  });
});

describe('the Employee ID: prefix chip and number', () => {
  it('starts on CCM, and takes digits only under a prefix', async () => {
    await show();
    await fireEvent.changeText(numberField(), '90a0-1 b');
    expect(numberField().props.value).toBe('9001');
    expect(numberField().props.keyboardType).toBe('number-pad');
    expect(numberField().props.autoComplete).toBe('username');
    expect(numberField().props.autoCapitalize).toBe('none');
  });

  it('sends the prefix and the number joined, exactly as the website builds it', async () => {
    mockSignIn.mockResolvedValue(fakeLoginResult());
    await show();
    await fill('9001', ' My Pass 1 ');
    await fireEvent.press(submitButton());
    await waitFor(() => expect(mockSignIn).toHaveBeenCalledTimes(1));
    expect(mockSignIn).toHaveBeenCalledWith({ staffId: 'CCM9001', password: ' My Pass 1 ' });
  });

  it('opens a menu of CCM, TGI, TP and Other ID from the chip, and the chip follows the choice', async () => {
    await show();
    await fireEvent.press(prefixChip());
    for (const name of ['CCM', 'TGI', 'TP', 'Other ID']) expect(screen.getByRole('menuitem', { name })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'CCM' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByRole('menuitem', { name: 'TGI' }).props.accessibilityState).toMatchObject({ selected: false });

    await fireEvent.press(screen.getByRole('menuitem', { name: 'TGI' }));
    expect(prefixChip('TGI')).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'TP' })).toBeNull();
  });

  it('lets VoiceOver reach every row: no accessible element (the backdrop) wraps the menu', async () => {
    await show();
    await fireEvent.press(prefixChip());
    // On iOS an accessible view hides its descendants from VoiceOver, so no ancestor of a row may be one.
    for (const name of ['CCM', 'TGI', 'TP', 'Other ID']) {
      let node = screen.getByRole('menuitem', { name }).parent;
      while (node) {
        expect(node.props.accessible).not.toBe(true);
        node = node.parent;
      }
    }
    // The backdrop is still there to tap outside, drawn behind the menu (a modal sibling, so a screen reader skips it), and
    // the menu itself is modal with an escape.
    const backdrop = screen.getByTestId('signin-employee-id-backdrop', { includeHiddenElements: true });
    expect(backdrop.props.accessibilityLabel).toBe('Close the list of prefixes');
    const menu = screen.getByTestId('signin-employee-id-menu');
    expect(menu.props.accessibilityViewIsModal).toBe(true);
    expect(backdrop.parent).toBe(menu.parent);
    await act(async () => {
      menu.props.onAccessibilityEscape();
    });
    expect(screen.queryByRole('menuitem', { name: 'TP' })).toBeNull();
  });

  it('waits for the chip to be measured before the menu shows, then opens under it', async () => {
    type Measure = (cb: (x: number, y: number, width: number, height: number) => void) => void;
    const proto = View.prototype as unknown as { measureInWindow: Measure };
    const measure = jest.spyOn(proto, 'measureInWindow').mockImplementation((cb) => cb(20, 300, 78, 46));
    try {
      await show();
      await fireEvent.press(prefixChip());
      const menu = () => screen.getByTestId('signin-employee-id-menu');
      // Not measured in the tick the keyboard is dismissed: the menu waits, unseen, for the modal to show.
      expect(measure).not.toHaveBeenCalled();
      expect(flat(menu().props.style)).toMatchObject({ opacity: 0 });
      // The modal is the menu's nearest ancestor with an onShow; the test modal never calls it, so call it as iOS would.
      let modal = menu().parent;
      while (modal && typeof modal.props.onShow !== 'function') modal = modal.parent;
      await act(async () => {
        (modal?.props.onShow as () => void)();
      });
      expect(flat(menu().props.style)).toMatchObject({ opacity: 1, top: 350, left: 20 });
      await fireEvent.press(screen.getByRole('menuitem', { name: 'CCM' }));
    } finally {
      measure.mockRestore();
    }
  });

  it.each([
    ['TGI', 'TGI', '9002', 'TGI9002'],
    ['TP', 'TP', '9001', 'TP9001'],
  ] as const)('sends %s and the digits as one ID', async (label, _prefix, digits, joined) => {
    mockSignIn.mockResolvedValue(fakeLoginResult());
    await show();
    await choosePrefix(label);
    await fill(digits, 'pass');
    await fireEvent.press(submitButton());
    await waitFor(() => expect(mockSignIn).toHaveBeenCalledWith({ staffId: joined, password: 'pass' }));
  });

  it('takes letters and digits under Other ID, sends a shared account as typed, and says "Enter your full ID"', async () => {
    mockSignIn.mockResolvedValue(fakeLoginResult());
    await show();
    await choosePrefix('Other ID');
    const field = screen.getByLabelText('Employee ID');
    expect(field.props.placeholder).toBe('Enter your full ID');
    expect(field.props.keyboardType).toBe('default');

    await fireEvent.changeText(field, 'gate-keeper');
    expect(field.props.value).toBe('gatekeeper');
    await fireEvent.changeText(passwordField(), 'pass');
    await fireEvent.press(submitButton());
    await waitFor(() => expect(mockSignIn).toHaveBeenCalledWith({ staffId: 'gatekeeper', password: 'pass' }));
  });

  it('sends a test account ID typed under Other ID in capitals: test0004', async () => {
    mockSignIn.mockResolvedValue(fakeLoginResult());
    await show();
    await choosePrefix('Other ID');
    const field = screen.getByLabelText('Employee ID');
    await fireEvent.changeText(field, 'test0004');
    expect(field.props.value).toBe('test0004');
    await fireEvent.changeText(passwordField(), 'pass');
    await fireEvent.press(submitButton());
    await waitFor(() => expect(mockSignIn).toHaveBeenCalledWith({ staffId: 'TEST0004', password: 'pass' }));
  });

  it('sets the prefix itself from a whole ID that is pasted or filled in: tgi9002', async () => {
    await show();
    await fireEvent.changeText(numberField(), 'tgi9002');
    expect(prefixChip('TGI')).toBeTruthy();
    expect(numberField().props.value).toBe('9002');
  });

  it('switches to Other ID for a whole word of four letters or more, such as a shared account', async () => {
    await show();
    await fireEvent.changeText(numberField(), 'sysadmin');
    expect(prefixChip('Other ID')).toBeTruthy();
    expect(screen.getByLabelText('Employee ID').props.value).toBe('sysadmin');
  });

  it('strips what the new mode does not allow when the prefix changes, and does not switch back to Other ID', async () => {
    await show();
    await choosePrefix('Other ID');
    await fireEvent.changeText(screen.getByLabelText('Employee ID'), 'sysadmin');
    await choosePrefix('TP');
    expect(prefixChip('TP')).toBeTruthy();
    expect(numberField().props.value).toBe('');
  });

  it('asks for the number and sends nothing when it is empty', async () => {
    await show();
    await fireEvent.changeText(passwordField(), 'pass');
    await fireEvent.press(submitButton());
    expect(await screen.findByText('Enter your employee ID.')).toBeTruthy();
    expect(mockSignIn).not.toHaveBeenCalled();
  });
});

describe('signing in with the password', () => {
  it('does not navigate itself: the session drives the root navigator', async () => {
    mockSignIn.mockResolvedValue(fakeLoginResult());
    await show();
    await fill('9001', 'pass');
    await fireEvent.press(submitButton());
    await waitFor(() => expect(mockSignIn).toHaveBeenCalledTimes(1));
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('submits from the keyboard on the password field', async () => {
    mockSignIn.mockResolvedValue(fakeLoginResult());
    await show();
    await fill('9001', 'pass');
    await fireEvent(passwordField(), 'submitEditing');
    await waitFor(() => expect(mockSignIn).toHaveBeenCalledWith({ staffId: 'CCM9001', password: 'pass' }));
  });

  it('asks for the missing password and sends nothing', async () => {
    await show();
    await fireEvent.changeText(numberField(), '9001');
    await fireEvent.press(submitButton());
    expect(await screen.findByText('Enter your password.')).toBeTruthy();
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  it('shows the server wrong-credentials message under the Employee ID and keeps what was typed', async () => {
    mockSignIn.mockRejectedValue(validationError({ user_id: ['The provided credentials are incorrect.'] }));
    await show();
    await fill('9001', 'wrong pass');
    await fireEvent.press(submitButton());

    expect(await screen.findByText('The provided credentials are incorrect.')).toBeTruthy();
    expect(screen.getByTestId('signin-employee-id-error')).toBeTruthy();
    expect(numberField().props.value).toBe('9001');
    expect(passwordField().props.value).toBe('wrong pass');
    expect(submitButton().props.accessibilityState?.busy).toBeFalsy();
  });

  it('shows a password field message under the password field', async () => {
    mockSignIn.mockRejectedValue(validationError({ password: ['The password is too long.'] }));
    await show();
    await fill('9001', 'x');
    await fireEvent.press(submitButton());
    expect(await screen.findByText('The password is too long.')).toBeTruthy();
    expect(screen.getByTestId('signin-password-error')).toBeTruthy();
  });

  it('clears a server message once the person edits a field', async () => {
    mockSignIn.mockRejectedValue(validationError({ user_id: ['The provided credentials are incorrect.'] }));
    await show();
    await fill('9001', 'wrong pass');
    await fireEvent.press(submitButton());
    await screen.findByText('The provided credentials are incorrect.');

    await fireEvent.changeText(passwordField(), 'better pass');
    expect(screen.queryByText('The provided credentials are incorrect.')).toBeNull();
  });

  it('shows the wait from Retry-After in the card when the person is locked out (429)', async () => {
    mockSignIn.mockRejectedValue(lockoutError(840));
    await show();
    await fill('9001', 'pass');
    await fireEvent.press(submitButton());
    expect(await screen.findByText('Too many tries. Try again in 14 minutes.')).toBeTruthy();
    expect(screen.getByTestId('signin-banner').props.accessibilityRole).toBe('alert');
    expect(numberField().props.value).toBe('9001');
  });

  it('says "1 minute" for a wait of 60 seconds and counts seconds below a minute', async () => {
    mockSignIn.mockRejectedValueOnce(lockoutError(60));
    await show();
    await fill('9001', 'pass');
    await fireEvent.press(submitButton());
    expect(await screen.findByText('Too many tries. Try again in 1 minute.')).toBeTruthy();

    mockSignIn.mockRejectedValueOnce(lockoutError(20));
    await fireEvent.press(submitButton());
    expect(await screen.findByText('Too many tries. Try again in 20 seconds.')).toBeTruthy();
  });

  it('keeps the typed values on a network error and says so', async () => {
    mockSignIn.mockRejectedValue(networkError());
    await show();
    await fill('9001', 'my pass');
    await fireEvent.press(submitButton());

    expect(await screen.findByText("Can't reach CoraFlow. Check your connection and try again.")).toBeTruthy();
    expect(numberField().props.value).toBe('9001');
    expect(passwordField().props.value).toBe('my pass');
  });

  it('shows the busy state and ignores a second press while signing in', async () => {
    let finish!: (value: unknown) => void;
    mockSignIn.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await show();
    await fill('9001', 'pass');
    await fireEvent.press(submitButton());

    expect(await screen.findByText('Signing in…')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Signing in…' }));
    expect(mockSignIn).toHaveBeenCalledTimes(1);

    await act(async () => finish(fakeLoginResult()));
    await waitFor(() => expect(screen.queryByText('Signing in…')).toBeNull());
  });

  it('ignores a second Return on the password field while the first sign-in is on its way', async () => {
    let finish!: (value: unknown) => void;
    mockSignIn.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await show();
    await fill('9001', 'pass');
    await fireEvent(passwordField(), 'submitEditing');
    await fireEvent(passwordField(), 'submitEditing');
    await waitFor(() => expect(mockSignIn).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(mockSignIn).toHaveBeenCalledTimes(1);

    await act(async () => finish(fakeLoginResult()));
    // Once the answer is in, Return works again.
    mockSignIn.mockResolvedValue(fakeLoginResult());
    await fireEvent(passwordField(), 'submitEditing');
    await waitFor(() => expect(mockSignIn).toHaveBeenCalledTimes(2));
  });

  it('does not navigate when the sign-in answers with a forced step: the shell routes on the session', async () => {
    mockSignIn.mockResolvedValue(fakeLoginResult('password', 'first_login'));
    await show();
    await fill('9001', 'Temp-1234');
    await fireEvent.press(submitButton());
    await waitFor(() => expect(mockSignIn).toHaveBeenCalled());
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('shows and hides the password with the eye, a 44 pt button', async () => {
    await show();
    expect(passwordField().props.secureTextEntry).toBe(true);
    const eye = screen.getByRole('button', { name: 'Show password' });
    await fireEvent.press(eye);
    expect(passwordField().props.secureTextEntry).toBe(false);
    expect(screen.getByRole('button', { name: 'Hide password' })).toBeTruthy();
    expect(flat(eye.props.style)).toMatchObject({ width: 44, height: 44 });
    await fireEvent.press(screen.getByRole('button', { name: 'Hide password' }));
    expect(passwordField().props.secureTextEntry).toBe(true);
  });
});

describe('the Password or PIN switch', () => {
  const pinPhone = () => mockProfile.mockResolvedValue(PROFILE);

  it('says under the PIN tab that this phone holds no PIN yet, instead of showing a field that cannot work', async () => {
    await show();
    await fireEvent.press(screen.getByRole('tab', { name: 'PIN sign-in' }));
    expect(screen.getByText('No PIN is set up on this phone yet. Sign in with your password once, then you can use a PIN here.')).toBeTruthy();
    expect(screen.queryByLabelText('PIN')).toBeNull();
    expect(submitButton('Sign in with PIN').props.accessibilityState).toMatchObject({ disabled: true });
    expect(mockPinSignIn).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Use my password' }));
    expect(passwordField()).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Password sign-in' }).props.accessibilityState).toMatchObject({ selected: true });
  });

  it('is not there on a shared phone, which has no PIN', async () => {
    mockShared.mockReturnValue(true);
    pinPhone();
    await show();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByTestId('signin-mode')).toBeNull();
  });

  it('shows two tabs when the phone holds a PIN, with Password chosen', async () => {
    pinPhone();
    await show();
    expect(screen.getByTestId('signin-mode').props).toMatchObject({ accessibilityRole: 'tablist', accessibilityLabel: 'How to sign in' });
    expect(screen.getByRole('tab', { name: 'Password sign-in' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByRole('tab', { name: 'PIN sign-in' }).props.accessibilityState).toMatchObject({ selected: false });
    expect(submitButton()).toBeTruthy();
  });

  it('swaps the Password field for the PIN field, and the button reads "Sign in with PIN"', async () => {
    pinPhone();
    await show();
    await fireEvent.press(screen.getByRole('tab', { name: 'PIN sign-in' }));

    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(screen.getByLabelText('PIN').props.placeholder).toBe('At least 6 digits');
    expect(screen.getByRole('button', { name: 'Forgot PIN?' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'PIN sign-in' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(submitButton('Sign in with PIN')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in with password' })).toBeNull();
  });

  it('keeps the button off until the PIN has 6 digits, takes digits only and at most 8', async () => {
    pinPhone();
    await show();
    await fireEvent.press(screen.getByRole('tab', { name: 'PIN sign-in' }));
    const field = screen.getByLabelText('PIN');
    expect(submitButton('Sign in with PIN').props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.changeText(field, '24-68a');
    expect(field.props.value).toBe('2468');
    expect(submitButton('Sign in with PIN').props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.changeText(field, '24681012345');
    expect(field.props.value).toBe('24681012');
    expect(field.props.secureTextEntry).toBe(true);
    expect(field.props.keyboardType).toBe('number-pad');
    expect(submitButton('Sign in with PIN').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('signs in with the PIN call, and the joined ID, not the password call', async () => {
    pinPhone();
    mockPinSignIn.mockResolvedValue(fakeLoginResult('pin'));
    await show({ staffId: 'CCM9001' });
    await fireEvent.press(screen.getByRole('tab', { name: 'PIN sign-in' }));
    await fireEvent.changeText(screen.getByLabelText('PIN'), '246810');
    await fireEvent.press(submitButton('Sign in with PIN'));

    await waitFor(() => expect(mockPinSignIn).toHaveBeenCalledWith({ staffId: 'CCM9001', pin: '246810' }));
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  it('goes back to the password with "Forgot PIN?"', async () => {
    pinPhone();
    await show();
    await fireEvent.press(screen.getByRole('tab', { name: 'PIN sign-in' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Forgot PIN?' }));
    expect(passwordField()).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Password sign-in' }).props.accessibilityState).toMatchObject({ selected: true });
  });

  it('says how many tries are left under the PIN field after a wrong PIN, and empties it', async () => {
    pinPhone();
    mockPinSignIn.mockRejectedValue(
      new ApiError({ status: 422, code: 'validation_failed', message: 'The PIN is incorrect.', fields: { pin: ['The PIN is incorrect.'] }, extra: { tries_left: 3 } }),
    );
    await show({ staffId: 'CCM9001' });
    await fireEvent.press(screen.getByRole('tab', { name: 'PIN sign-in' }));
    await fireEvent.changeText(screen.getByLabelText('PIN'), '246810');
    await fireEvent.press(submitButton('Sign in with PIN'));

    expect(await screen.findByText('Wrong PIN. 3 tries left.')).toBeTruthy();
    expect(screen.getByTestId('signin-pin-error')).toBeTruthy();
    expect(screen.getByLabelText('PIN').props.value).toBe('');
    expect(screen.getByRole('tab', { name: 'PIN sign-in' }).props.accessibilityState).toMatchObject({ selected: true });
  });

  it('turns the PIN into "PIN locked" and goes back to the password when the server says it is locked', async () => {
    pinPhone();
    mockPinSignIn.mockRejectedValue(
      new ApiError({ status: 409, code: 'pin_locked', reason: 'pin_locked', message: 'Your PIN is locked after 5 wrong tries.' }),
    );
    await show({ staffId: 'CCM9001' });
    await fireEvent.press(screen.getByRole('tab', { name: 'PIN sign-in' }));
    await fireEvent.changeText(screen.getByLabelText('PIN'), '246810');
    await fireEvent.press(submitButton('Sign in with PIN'));

    expect(await screen.findByText('Your PIN is locked after 5 wrong tries.')).toBeTruthy();
    expect(passwordField()).toBeTruthy();
    const locked = screen.getByRole('tab', { name: 'PIN locked' });
    expect(locked.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('signin-notice').props.accessibilityRole).toBe('alert');
  });

  it('goes back to the password with the fixed sentence when the PIN is not set up for that ID', async () => {
    pinPhone();
    mockPinSignIn.mockRejectedValue(
      new ApiError({ status: 422, code: 'validation_failed', reason: 'pin_unavailable', message: SIGNIN_REASON_SENTENCES.pin_unavailable }),
    );
    await show({ staffId: 'CCM9001' });
    await fireEvent.press(screen.getByRole('tab', { name: 'PIN sign-in' }));
    await fireEvent.changeText(screen.getByLabelText('PIN'), '246810');
    await fireEvent.press(submitButton('Sign in with PIN'));

    expect(await screen.findByText(SIGNIN_REASON_SENTENCES.pin_unavailable)).toBeTruthy();
    expect(passwordField()).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'PIN locked' })).toBeNull();
  });

  it('shows "PIN locked" at once when the PIN screen hands over a lock', async () => {
    pinPhone();
    handOverToPassword('pin_locked', 'Your PIN is locked after 5 wrong tries. Sign in with your password.');
    await show({ staffId: 'CCM9001', reason: 'pin_locked' });
    expect(screen.getByRole('tab', { name: 'PIN locked' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('Your PIN is locked after 5 wrong tries. Sign in with your password.')).toBeTruthy();
  });
});

describe('Remember me on this device', () => {
  const remember = () => screen.getByRole('checkbox', { name: 'Remember me on this device' });

  it('is ticked by default, as on the website, and a tap unticks and ticks it', async () => {
    await show();
    expect(remember().props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(remember());
    expect(remember().props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(remember());
    expect(remember().props.accessibilityState).toMatchObject({ checked: true });
    expect(flat(remember().props.style)).toMatchObject({ minHeight: 44 });
  });

  it('keeps the person when ticked: nothing is marked to be forgotten', async () => {
    mockSignIn.mockResolvedValue(fakeLoginResult());
    await kv.set('device.signin.keep', false);
    await show();
    await fill('9001', 'pass');
    await fireEvent.press(submitButton());
    await waitFor(async () => expect(await kv.get('device.signin.keep')).toBeNull());
  });

  it('marks the person to be forgotten at the next sign-out when unticked, once the sign-in has worked', async () => {
    mockSignIn.mockResolvedValue(fakeLoginResult());
    await show();
    await fireEvent.press(remember());
    await fill('9001', 'pass');
    await fireEvent.press(submitButton());
    await waitFor(async () => expect(await kv.get('device.signin.keep')).toBe(false));
  });

  it('changes nothing when the sign-in fails, however the box is ticked', async () => {
    mockSignIn.mockRejectedValue(validationError({ user_id: ['The provided credentials are incorrect.'] }));
    await show();
    await fireEvent.press(remember());
    await fill('9001', 'wrong');
    await fireEvent.press(submitButton());
    await screen.findByText('The provided credentials are incorrect.');
    expect(await kv.get('device.signin.keep')).toBeNull();
  });

  it('is written for a PIN sign-in as well', async () => {
    mockProfile.mockResolvedValue(PROFILE);
    mockPinSignIn.mockResolvedValue(fakeLoginResult('pin'));
    await show({ staffId: 'CCM9001' });
    await fireEvent.press(remember());
    await fireEvent.press(screen.getByRole('tab', { name: 'PIN sign-in' }));
    await fireEvent.changeText(screen.getByLabelText('PIN'), '246810');
    await fireEvent.press(submitButton('Sign in with PIN'));
    await waitFor(async () => expect(await kv.get('device.signin.keep')).toBe(false));
  });

  it('follows the box for a passkey, Google or Apple sign-in: the slot gets a callback that writes it', async () => {
    let onSignedIn: ((result: ReturnType<typeof fakeLoginResult>) => void) | undefined;
    setSigninMethodsComponent((props) => {
      onSignedIn = props.onSignedIn;
      return <Text testID="signin-methods-test">methods</Text>;
    });
    await show();
    await fireEvent.press(remember());
    await act(async () => onSignedIn?.(fakeLoginResult()));
    expect(await kv.get('device.signin.keep')).toBe(false);
  });

  it('is not offered on a shared phone, which keeps nobody', async () => {
    mockShared.mockReturnValue(true);
    mockSignIn.mockResolvedValue(fakeLoginResult());
    await show();
    expect(screen.queryByRole('checkbox')).toBeNull();
    await fill('9001', 'pass');
    await fireEvent.press(submitButton());
    await waitFor(() => expect(mockSignIn).toHaveBeenCalled());
    expect(await kv.get('device.signin.keep')).toBeNull();
  });

  it('starts the form with the person the phone remembers, and not when it was told to forget them', async () => {
    await stored.lastStaffId.set('TGI9002');
    await show();
    expect(prefixChip('TGI')).toBeTruthy();
    expect(numberField().props.value).toBe('9002');
    await screen.unmount();

    await kv.set('device.signin.keep', false);
    await show();
    expect(prefixChip('CCM')).toBeTruthy();
    expect(numberField().props.value).toBe('');
  });

  it('prefers the ID the PIN screen hands over, and never overwrites what the person has typed', async () => {
    await stored.lastStaffId.set('TGI9002');
    await show({ staffId: 'CCM9001' });
    expect(prefixChip('CCM')).toBeTruthy();
    expect(numberField().props.value).toBe('9001');
  });

  it('shows a remembered sysadmin-style ID under Other ID', async () => {
    await stored.lastStaffId.set('sysadmin');
    await show();
    expect(prefixChip('Other ID')).toBeTruthy();
    expect(screen.getByLabelText('Employee ID').props.value).toBe('sysadmin');
  });
});

describe('around the form', () => {
  it('opens forgot password', async () => {
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Forgot password?' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/(auth)/forgot');
  });

  it('has a back button to the PIN screen only when there is a screen to go back to', async () => {
    await show();
    expect(screen.queryByLabelText('Back to PIN')).toBeNull();
    await screen.unmount();

    mockRouter.canGoBack.mockReturnValue(true);
    await show();
    await fireEvent.press(screen.getByLabelText('Back to PIN'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('starts with the staff ID the PIN screen was showing, and shows the server sentence it kept for the reason', async () => {
    handOverToPassword('pin_locked', 'Your PIN is locked after 5 wrong tries. Sign in with your password.');
    await show({ staffId: 'CCM9001', reason: 'pin_locked' });
    expect(numberField().props.value).toBe('9001');
    expect(screen.getByText('Your PIN is locked after 5 wrong tries. Sign in with your password.')).toBeTruthy();
  });

  it('shows the fixed sentence for a reason when no server sentence was kept (a link, or a second visit)', async () => {
    await show({ reason: 'pin_unavailable' });
    expect(screen.getByText(SIGNIN_REASON_SENTENCES.pin_unavailable)).toBeTruthy();
  });

  it('forgets the kept server sentence once shown, and never uses one kept for another reason', async () => {
    handOverToPassword('pin_locked', 'Kept for the locked PIN.');
    await show({ reason: 'pin_unavailable' });
    expect(screen.queryByText('Kept for the locked PIN.')).toBeNull();
    expect(screen.getByText(SIGNIN_REASON_SENTENCES.pin_unavailable)).toBeTruthy();
    await screen.unmount();

    await show({ reason: 'pin_locked' });
    expect(screen.queryByText('Kept for the locked PIN.')).toBeNull();
    expect(screen.getByText(SIGNIN_REASON_SENTENCES.pin_locked)).toBeTruthy();
  });

  it('renders what the shell registered in the methods slot, under the form', async () => {
    setSigninMethodsComponent(() => <Text testID="signin-methods-test">passkey, Google and Apple</Text>);
    await show();
    expect(screen.getByTestId('signin-methods-test')).toBeTruthy();
  });

  it('picks the slot up when it is registered after the screen is on show', async () => {
    await show();
    expect(screen.queryByTestId('signin-methods-test')).toBeNull();
    await act(async () => setSigninMethodsComponent(() => <Text testID="signin-methods-test">methods</Text>));
    expect(screen.getByTestId('signin-methods-test')).toBeTruthy();
  });

  it('says why the last session ended (here: an idle shared phone)', async () => {
    mockSession.mockReturnValue({ signOutReason: 'idle' });
    await show();
    expect(screen.getByText('You were signed out because this phone was not used for a while.')).toBeTruthy();
  });

  it('says nothing when the person ended the session themselves', async () => {
    mockSession.mockReturnValue({ signOutReason: 'user' });
    await show();
    expect(screen.queryByTestId('signin-notice')).toBeNull();
  });
});

describe('VoiceOver and touch', () => {
  it('labels every control: prefix, number, password, eye, remember, switch and the buttons', async () => {
    mockProfile.mockResolvedValue(PROFILE);
    await show();
    expect(screen.getByLabelText('Employee ID prefix, CCM')).toBeTruthy();
    expect(screen.getByLabelText('Employee number')).toBeTruthy();
    expect(screen.getByLabelText('Password')).toBeTruthy();
    expect(screen.getByLabelText('Show password')).toBeTruthy();
    expect(screen.getByLabelText('Remember me on this device')).toBeTruthy();
    expect(screen.getByLabelText('Password sign-in')).toBeTruthy();
    expect(screen.getByLabelText('PIN sign-in')).toBeTruthy();
    expect(screen.getByLabelText('Forgot password?')).toBeTruthy();
    expect(screen.getByLabelText('Sign in with password')).toBeTruthy();
    expect(prefixChip().props.accessibilityHint).toBe('Opens the list of prefixes');
  });

  it('keeps every target at 44 pt or more', async () => {
    mockProfile.mockResolvedValue(PROFILE);
    await show();
    expect(flat(prefixChip().props.style)).toMatchObject({ minHeight: 44 });
    expect(flat(screen.getByRole('tab', { name: 'Password sign-in' }).props.style)).toMatchObject({ minHeight: 44 });
    expect(flat(submitButton().props.style)).toMatchObject({ minHeight: 52 });
    // The small link reaches 44 pt with its hit slop: its line of caption text plus the slop above and below.
    const link = screen.getByRole('button', { name: 'Forgot password?' });
    const { top, bottom } = link.props.hitSlop as { top: number; bottom: number };
    expect(typeSpecs.caption.lineHeight + top + bottom).toBeGreaterThanOrEqual(44);
  });

  it('lets the text grow with the system text size: no field has a fixed height', async () => {
    await show();
    for (const field of [numberField(), passwordField()]) {
      expect(flat(field.props.style).height).toBeUndefined();
      expect(field.props.allowFontScaling).toBe(true);
      expect(field.props.maxFontSizeMultiplier).toBeGreaterThanOrEqual(1.3);
    }
  });

  it('announces a field error and a form message when they appear', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    mockSignIn.mockRejectedValueOnce(validationError({ user_id: ['The provided credentials are incorrect.'] }));
    await show();
    await fill('9001', 'bad');
    await fireEvent.press(submitButton());
    await screen.findByText('The provided credentials are incorrect.');
    expect(announce).toHaveBeenCalledWith('The provided credentials are incorrect.');

    mockSignIn.mockRejectedValueOnce(lockoutError(120));
    await fireEvent.press(submitButton());
    await screen.findByText('Too many tries. Try again in 2 minutes.');
    expect(announce).toHaveBeenCalledWith('Too many tries. Try again in 2 minutes.');
    // The message is an alert region, so a screen reader reads it as one.
    expect(screen.getByTestId('signin-banner').props.accessibilityRole).toBe('alert');
    announce.mockRestore();
  });

  it('gives the inputs the right autofill hints and hides the password', async () => {
    await show();
    expect(numberField().props.autoComplete).toBe('username');
    expect(numberField().props.textContentType).toBe('username');
    expect(passwordField().props.autoComplete).toBe('current-password');
    expect(passwordField().props.textContentType).toBe('password');
    expect(passwordField().props.secureTextEntry).toBe(true);
    expect(numberField().props.keyboardAppearance).toBe('light');
  });
});
