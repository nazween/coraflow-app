import React from 'react';
import { BackHandler } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { chooseNewPin, completeFirstLoginPassword, signOut } from '@/lib/auth';
import { confirm } from '@/ui/overlays/confirm';
import { renderThemed } from '@/ui/primitives/testing';

import { lockoutError, networkError, validationError } from '../../components/testing';
import { ForcedPasswordScreen } from '../../screens/ForcedPasswordScreen';
import { ForcedPinScreen } from '../../screens/ForcedPinScreen';
import { ApiError } from '@/lib/api';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
}));

jest.mock('@/lib/auth', () => ({
  completeFirstLoginPassword: jest.fn(),
  chooseNewPin: jest.fn(),
  signOut: jest.fn(),
}));
jest.mock('@/ui/overlays/confirm', () => ({ confirm: jest.fn() }));

const mockPassword = completeFirstLoginPassword as jest.Mock;
const mockPin = chooseNewPin as jest.Mock;
const mockSignOut = signOut as jest.Mock;
const mockConfirm = confirm as jest.Mock;

beforeEach(() => {
  [mockPassword, mockPin, mockSignOut, mockConfirm].forEach((mock) => mock.mockReset());
  Object.values(mockRouter).forEach((fn) => fn.mockClear());
});

/** The handler the screen gave the Android back button. */
function captureBackHandler() {
  const add = jest.spyOn(BackHandler, 'addEventListener');
  return {
    press: () => {
      const calls = add.mock.calls.filter(([event]) => event === 'hardwareBackPress');
      return (calls[calls.length - 1][1] as () => boolean)();
    },
    restore: () => add.mockRestore(),
  };
}

describe('forced first login: the new password', () => {
  const fillAll = async (current: string, next: string, confirmation: string) => {
    await fireEvent.changeText(screen.getByLabelText('Current password'), current);
    await fireEvent.changeText(screen.getByLabelText('New password'), next);
    await fireEvent.changeText(screen.getByLabelText('Confirm new password'), confirmation);
  };
  const save = () => fireEvent.press(screen.getByRole('button', { name: 'Save new password' }));

  it('has no back button, offers "Sign out", and shows the title as a header', async () => {
    await renderThemed(<ForcedPasswordScreen />);
    expect(screen.queryByLabelText('Back')).toBeNull();
    expect(screen.queryByLabelText('Back to PIN')).toBeNull();
    expect(screen.getByLabelText('Sign out')).toBeTruthy();
    expect(screen.getAllByRole('header', { name: 'Choose a new password' }).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Current password').props.secureTextEntry).toBe(true);
  });

  it('cannot be dismissed with the Android back button', async () => {
    const back = captureBackHandler();
    await renderThemed(<ForcedPasswordScreen />);
    let handled = false;
    await act(async () => {
      handled = back.press();
    });
    expect(handled).toBe(true);
    expect(mockRouter.back).not.toHaveBeenCalled();
    back.restore();
  });

  it('sends the new password and does not navigate: the session moves on when the server answers', async () => {
    mockPassword.mockResolvedValue(null);
    await renderThemed(<ForcedPasswordScreen />);
    await fillAll('Temp-1234', 'A better one 9', 'A better one 9');
    await save();

    await waitFor(() => expect(mockPassword).toHaveBeenCalledTimes(1));
    expect(mockPassword).toHaveBeenCalledWith({
      currentPassword: 'Temp-1234',
      password: 'A better one 9',
      passwordConfirmation: 'A better one 9',
    });
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('ignores a second Return while the new password is on its way', async () => {
    let finish!: (value: unknown) => void;
    mockPassword.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await renderThemed(<ForcedPasswordScreen />);
    await fillAll('Temp-1234', 'A better one 9', 'A better one 9');
    await fireEvent(screen.getByLabelText('Confirm new password'), 'submitEditing');
    await fireEvent(screen.getByLabelText('Confirm new password'), 'submitEditing');
    await waitFor(() => expect(mockPassword).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(mockPassword).toHaveBeenCalledTimes(1);
    await act(async () => finish(null));
  });

  it('wants every field', async () => {
    await renderThemed(<ForcedPasswordScreen />);
    await save();
    expect(await screen.findByText('Enter your current password.')).toBeTruthy();
    expect(screen.getByText('The new password must be at least 8 characters.')).toBeTruthy();
    expect(screen.getByText('Enter the new password again.')).toBeTruthy();
    expect(mockPassword).not.toHaveBeenCalled();
  });

  it('wants at least 8 characters', async () => {
    await renderThemed(<ForcedPasswordScreen />);
    await fillAll('Temp-1234', 'short1', 'short1');
    await save();
    // The hint and the error share the line; the error replaces the hint.
    expect(await screen.findByText('The new password must be at least 8 characters.')).toBeTruthy();
    expect(mockPassword).not.toHaveBeenCalled();
  });

  it('wants the new password confirmed', async () => {
    await renderThemed(<ForcedPasswordScreen />);
    await fillAll('Temp-1234', 'A better one 9', 'A better one 8');
    await save();
    expect(await screen.findByText('The two passwords do not match.')).toBeTruthy();
    expect(mockPassword).not.toHaveBeenCalled();
  });

  it('wants a new password that is different from the current one', async () => {
    await renderThemed(<ForcedPasswordScreen />);
    await fillAll('Same-pass-1', 'Same-pass-1', 'Same-pass-1');
    await save();
    expect(await screen.findByText('The new password must be different from the current password.')).toBeTruthy();
    expect(mockPassword).not.toHaveBeenCalled();
  });

  it('shows the server message under the current password and keeps the typing', async () => {
    mockPassword.mockRejectedValue(validationError({ current_password: ['Current password is incorrect.'] }));
    await renderThemed(<ForcedPasswordScreen />);
    await fillAll('Wrong-1234', 'A better one 9', 'A better one 9');
    await save();
    expect(await screen.findByText('Current password is incorrect.')).toBeTruthy();
    expect(screen.getByLabelText('New password').props.value).toBe('A better one 9');
  });

  it('shows the wait on a lockout (429) and a plain sentence when there is no connection', async () => {
    mockPassword.mockRejectedValueOnce(lockoutError(900));
    await renderThemed(<ForcedPasswordScreen />);
    await fillAll('Temp-1234', 'A better one 9', 'A better one 9');
    await save();
    expect(await screen.findByText('Too many tries. Try again in 15 minutes.')).toBeTruthy();

    mockPassword.mockRejectedValueOnce(networkError());
    await save();
    expect(await screen.findByText("Can't reach CoraFlow. Check your connection and try again.")).toBeTruthy();
    expect(screen.getByLabelText('Current password').props.value).toBe('Temp-1234');
  });

  it('signs out from the bar', async () => {
    mockSignOut.mockResolvedValue('signed_out');
    await renderThemed(<ForcedPasswordScreen />);
    await fireEvent.press(screen.getByLabelText('Sign out'));
    await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
    expect(mockSignOut).toHaveBeenCalledWith();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('asks before it signs out when writes are still waiting, and signs out for good only if they agree', async () => {
    mockSignOut.mockResolvedValueOnce('needs_confirmation').mockResolvedValueOnce('signed_out');
    mockConfirm.mockResolvedValue(true);
    await renderThemed(<ForcedPasswordScreen />);
    await fireEvent.press(screen.getByLabelText('Sign out'));

    await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(2));
    expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining({ confirmLabel: 'Sign out', destructive: true }));
    expect(mockSignOut).toHaveBeenLastCalledWith({ force: true });
  });

  it('stays signed in when they decline', async () => {
    mockSignOut.mockResolvedValue('needs_confirmation');
    mockConfirm.mockResolvedValue(false);
    await renderThemed(<ForcedPasswordScreen />);
    await fireEvent.press(screen.getByLabelText('Sign out'));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });
});

describe('forced new PIN', () => {
  const fillPin = async (pin: string, confirmation: string) => {
    await fireEvent.changeText(screen.getByLabelText('New PIN'), pin);
    await fireEvent.changeText(screen.getByLabelText('Confirm new PIN'), confirmation);
  };
  const save = () => fireEvent.press(screen.getByRole('button', { name: 'Save new PIN' }));

  it('has no back button, offers "Sign out", and cannot be dismissed with the Android back button', async () => {
    const back = captureBackHandler();
    await renderThemed(<ForcedPinScreen />);
    expect(screen.queryByLabelText('Back')).toBeNull();
    expect(screen.getByLabelText('Sign out')).toBeTruthy();
    expect(screen.getAllByRole('header', { name: 'Choose a new PIN' }).length).toBeGreaterThan(0);
    let handled = false;
    await act(async () => {
      handled = back.press();
    });
    expect(handled).toBe(true);
    back.restore();
  });

  it('takes digits only, at most 8, on a number keyboard', async () => {
    await renderThemed(<ForcedPinScreen />);
    const field = screen.getByLabelText('New PIN');
    expect(field.props.keyboardType).toBe('number-pad');
    expect(field.props.secureTextEntry).toBe(true);
    await fireEvent.changeText(field, '12ab34-56 7890');
    expect(field.props.value).toBe('12345678');
  });

  it('sends a good PIN and does not navigate', async () => {
    mockPin.mockResolvedValue(null);
    await renderThemed(<ForcedPinScreen />);
    await fillPin('246810', '246810');
    await save();
    await waitFor(() => expect(mockPin).toHaveBeenCalledTimes(1));
    expect(mockPin).toHaveBeenCalledWith({ pin: '246810', pinConfirmation: '246810' });
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('accepts 8 digits', async () => {
    mockPin.mockResolvedValue(null);
    await renderThemed(<ForcedPinScreen />);
    await fillPin('24681012', '24681012');
    await save();
    await waitFor(() => expect(mockPin).toHaveBeenCalledWith({ pin: '24681012', pinConfirmation: '24681012' }));
  });

  it.each([
    ['12345', 'Use 6 to 8 digits.'],
    ['555555', 'That PIN is too easy to guess.'],
    ['123456', 'That PIN is too easy to guess.'],
    ['987654', 'That PIN is too easy to guess.'],
  ])('refuses %s with the server wording and sends nothing', async (pin, sentence) => {
    await renderThemed(<ForcedPinScreen />);
    await fillPin(pin, pin);
    await save();
    expect(await screen.findByText(sentence)).toBeTruthy();
    expect(mockPin).not.toHaveBeenCalled();
  });

  it('wants the same PIN twice', async () => {
    await renderThemed(<ForcedPinScreen />);
    await fillPin('246810', '246811');
    await save();
    expect(await screen.findByText('The two PINs do not match.')).toBeTruthy();
    expect(mockPin).not.toHaveBeenCalled();
  });

  it('shows what the server refuses under the PIN (a birth date, for one)', async () => {
    mockPin.mockRejectedValue(validationError({ pin: ["Don't use your date of birth."] }));
    await renderThemed(<ForcedPinScreen />);
    await fillPin('246810', '246810');
    await save();
    expect(await screen.findByText("Don't use your date of birth.")).toBeTruthy();
  });

  it('asks for the password when the server wants a recent full sign-in, then sends it with the PIN', async () => {
    mockPin
      .mockRejectedValueOnce(new ApiError({ status: 403, code: 'forbidden', message: 'Confirm your password.', reason: 'recent_auth_required' }))
      .mockResolvedValueOnce(null);
    await renderThemed(<ForcedPinScreen />);
    expect(screen.queryByLabelText('Your password')).toBeNull();
    await fillPin('246810', '246810');
    await save();

    expect(await screen.findByLabelText('Your password')).toBeTruthy();
    expect(screen.getByText('For your security, enter your password to finish.')).toBeTruthy();

    // Without the password nothing is sent again.
    await save();
    expect(await screen.findByText('Enter your password.')).toBeTruthy();
    expect(mockPin).toHaveBeenCalledTimes(1);

    await fireEvent.changeText(screen.getByLabelText('Your password'), 'My Pass 1');
    await save();
    await waitFor(() => expect(mockPin).toHaveBeenCalledTimes(2));
    expect(mockPin).toHaveBeenLastCalledWith({ pin: '246810', pinConfirmation: '246810', currentPassword: 'My Pass 1' });
  });

  it('signs out from the bar', async () => {
    mockSignOut.mockResolvedValue('signed_out');
    await renderThemed(<ForcedPinScreen />);
    await fireEvent.press(screen.getByLabelText('Sign out'));
    await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
  });
});
