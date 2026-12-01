import React from 'react';
import { BackHandler } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { renderThemed } from '@/ui/primitives/testing';

import { fakeLoginResult, lockoutError, networkError, validationError } from '../../components/testing';
import { RESEND_AFTER_SECONDS, codeSentMessage, requestResetCode, resetPassword, verifyResetCode } from '../../recovery';
import { CODE_ERROR_HOLD_MS } from '../../screens/ForgotCodeStep';
import { ForgotPasswordScreen } from '../../screens/ForgotPasswordScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
}));

jest.mock('@/lib/auth', () => ({
  acceptLogin: jest.fn(),
  isPhoneSharedMode: jest.fn(() => false),
}));

jest.mock('../../recovery', () => ({
  ...jest.requireActual('../../recovery'),
  requestResetCode: jest.fn(),
  verifyResetCode: jest.fn(),
  resetPassword: jest.fn(),
}));

const mockRequest = requestResetCode as jest.Mock;
const mockVerify = verifyResetCode as jest.Mock;
const mockReset = resetPassword as jest.Mock;

const SENT_EMAIL = codeSentMessage('email');
const WRONG_CODE = 'That code is not right, or it has expired. Ask for a new code.';
const RULE = 'Use at least 8 characters, with an upper-case letter, a lower-case letter and a number.';

const settle = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

async function show() {
  const view = await renderThemed(<ForgotPasswordScreen />);
  await act(async () => {});
  return view;
}

/** Step 1 done: id typed, Email chosen, code asked for. */
async function toCodeStep() {
  mockRequest.mockResolvedValue({ message: SENT_EMAIL, expiresIn: 600 });
  await fireEvent.changeText(screen.getByLabelText('Staff ID'), 'test0001');
  await fireEvent.press(screen.getByRole('radio', { name: 'Email' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));
  await screen.findByTestId('forgot-code');
}

async function toPasswordStep() {
  await toCodeStep();
  mockVerify.mockResolvedValue({ resetTicket: 'ticket-1', expiresIn: 600 });
  await fireEvent.changeText(screen.getByTestId('forgot-code'), '123450');
  await screen.findByTestId('forgot-password');
}

beforeEach(() => {
  jest.useFakeTimers();
  [mockRequest, mockVerify, mockReset].forEach((mock) => mock.mockReset());
  Object.values(mockRouter).forEach((fn) => fn.mockClear());
  mockRouter.canGoBack.mockReturnValue(true);
});
afterEach(() => {
  jest.useRealTimers();
});

describe('step 1: the staff ID and where to send the code', () => {
  it('has a labelled staff ID, a WhatsApp / Email choice and "Send code"', async () => {
    await show();
    expect(screen.getByLabelText('Staff ID')).toBeTruthy();
    expect(screen.getByTestId('forgot-channel')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'WhatsApp' }).props.accessibilityState?.checked).toBe(true);
    expect(screen.getByRole('radio', { name: 'Email' }).props.accessibilityState?.checked).toBe(false);
    expect(screen.getByRole('button', { name: 'Send code' })).toBeTruthy();
    expect(screen.getAllByRole('header', { name: 'Forgot password' }).length).toBeGreaterThan(0);
  });

  it('asks for the staff ID and sends nothing without it', async () => {
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByText('Enter your staff ID.')).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('sends the staff ID upper-cased and trimmed with the chosen channel, then shows the same confirmation for every id', async () => {
    await show();
    mockRequest.mockResolvedValue({ message: codeSentMessage('whatsapp'), expiresIn: 600 });
    await fireEvent.changeText(screen.getByLabelText('Staff ID'), '  test0001 ');
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));

    await waitFor(() => expect(mockRequest).toHaveBeenCalledWith({ staffId: 'TEST0001', channel: 'whatsapp' }));
    expect(await screen.findByTestId('forgot-confirmation')).toBeTruthy();
    expect(screen.getByText('If that staff ID is registered, a code has been sent to its WhatsApp number.')).toBeTruthy();
  });

  it('shows the wait from Retry-After when too many codes were asked for (429) and stays on the step', async () => {
    await show();
    mockRequest.mockRejectedValue(lockoutError(600));
    await fireEvent.changeText(screen.getByLabelText('Staff ID'), 'TEST0001');
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByText('Too many tries. Try again in 10 minutes.')).toBeTruthy();
    expect(screen.queryByTestId('forgot-code')).toBeNull();
    expect(screen.getByLabelText('Staff ID').props.value).toBe('TEST0001');
  });

  it('keeps the typed values and says so when there is no connection', async () => {
    await show();
    mockRequest.mockRejectedValue(networkError());
    await fireEvent.changeText(screen.getByLabelText('Staff ID'), 'TEST0001');
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByText("Can't reach CoraFlow. Check your connection and try again.")).toBeTruthy();
    expect(screen.getByLabelText('Staff ID').props.value).toBe('TEST0001');
  });
});

describe('recovery: the happy path', () => {
  it('goes from the staff ID to the code to a new password, and signs in', async () => {
    await show();
    await toCodeStep();
    expect(mockRequest).toHaveBeenCalledWith({ staffId: 'TEST0001', channel: 'email' });
    expect(screen.getByText(SENT_EMAIL)).toBeTruthy();
    expect(screen.getByLabelText('6-digit code')).toBeTruthy();

    // Six digits check the code at once.
    mockVerify.mockResolvedValue({ resetTicket: 'ticket-1', expiresIn: 600 });
    await fireEvent.changeText(screen.getByTestId('forgot-code'), '123450');
    await waitFor(() => expect(mockVerify).toHaveBeenCalledWith({ staffId: 'TEST0001', code: '123450' }));
    expect(await screen.findByLabelText('New password')).toBeTruthy();

    // The new password signs this phone in; the session then moves the shell on.
    mockReset.mockResolvedValue(fakeLoginResult('otp_reset'));
    await fireEvent.changeText(screen.getByLabelText('New password'), 'Fresh pass 7');
    await fireEvent.changeText(screen.getByLabelText('Confirm new password'), 'Fresh pass 7');
    await fireEvent.press(screen.getByRole('button', { name: 'Set password and sign in' }));

    await waitFor(() => expect(mockReset).toHaveBeenCalledTimes(1));
    expect(mockReset).toHaveBeenCalledWith({ resetTicket: 'ticket-1', password: 'Fresh pass 7', passwordConfirmation: 'Fresh pass 7' });
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('checks the password rule before it sends anything', async () => {
    await show();
    await toPasswordStep();
    await fireEvent.changeText(screen.getByLabelText('New password'), 'weakpass');
    await fireEvent.changeText(screen.getByLabelText('Confirm new password'), 'otherpass');
    await fireEvent.press(screen.getByRole('button', { name: 'Set password and sign in' }));

    expect(await screen.findByText('The two passwords do not match.')).toBeTruthy();
    expect(screen.getAllByText(RULE).length).toBeGreaterThan(0);
    expect(mockReset).not.toHaveBeenCalled();
  });

  it('shows the password message of the server under the field', async () => {
    await show();
    await toPasswordStep();
    mockReset.mockRejectedValue(validationError({ password: ['That password is not allowed.'] }));
    await fireEvent.changeText(screen.getByLabelText('New password'), 'Fresh pass 7');
    await fireEvent.changeText(screen.getByLabelText('Confirm new password'), 'Fresh pass 7');
    await fireEvent.press(screen.getByRole('button', { name: 'Set password and sign in' }));
    expect(await screen.findByText('That password is not allowed.')).toBeTruthy();
    expect(screen.getByLabelText('New password').props.value).toBe('Fresh pass 7');
  });

  it('goes back to the code step, with "Send a new code" ready, when the ticket has expired', async () => {
    await show();
    await toPasswordStep();
    mockReset.mockRejectedValue(validationError({ reset_ticket: ['This reset link has expired. Ask for a new code.'] }));
    await fireEvent.changeText(screen.getByLabelText('New password'), 'Fresh pass 7');
    await fireEvent.changeText(screen.getByLabelText('Confirm new password'), 'Fresh pass 7');
    await fireEvent.press(screen.getByRole('button', { name: 'Set password and sign in' }));

    expect(await screen.findByText('This reset link has expired. Ask for a new code.')).toBeTruthy();
    expect(screen.getByTestId('forgot-code')).toBeTruthy();
    expect(screen.getByTestId('forgot-resend').props.accessibilityState?.disabled).toBeFalsy();
    expect(screen.getByText('Send a new code')).toBeTruthy();
  });
});

describe('step 2: the code', () => {
  it('shows a wrong code as an error under the boxes, then empties them for another try', async () => {
    await show();
    await toCodeStep();
    mockVerify.mockRejectedValueOnce(validationError({ otp: [WRONG_CODE] }));
    await fireEvent.changeText(screen.getByTestId('forgot-code'), '000000');

    expect(await screen.findByText(WRONG_CODE)).toBeTruthy();
    expect(screen.getByTestId('forgot-code').props.value).toBe('000000');
    await settle(CODE_ERROR_HOLD_MS + 50);
    expect(screen.getByTestId('forgot-code').props.value).toBe('');

    // The same step takes a second try.
    mockVerify.mockResolvedValueOnce({ resetTicket: 'ticket-2', expiresIn: 600 });
    await fireEvent.changeText(screen.getByTestId('forgot-code'), '123450');
    expect(await screen.findByLabelText('New password')).toBeTruthy();
  });

  it('keeps what the person types when they start a new code during the red flash', async () => {
    await show();
    await toCodeStep();
    mockVerify.mockRejectedValueOnce(validationError({ otp: [WRONG_CODE] }));
    await fireEvent.changeText(screen.getByTestId('forgot-code'), '000000');
    await screen.findByText(WRONG_CODE);

    await fireEvent.changeText(screen.getByTestId('forgot-code'), '1');
    await settle(CODE_ERROR_HOLD_MS + 50);
    expect(screen.getByTestId('forgot-code').props.value).toBe('1');
    expect(screen.queryByText(WRONG_CODE)).toBeNull();
  });

  it('allows a new code only after 30 seconds, counting down', async () => {
    expect(RESEND_AFTER_SECONDS).toBe(30);
    await show();
    await toCodeStep();

    const resend = () => screen.getByTestId('forgot-resend');
    expect(screen.getByText('Send a new code in 30 s')).toBeTruthy();
    expect(resend().props.accessibilityState?.disabled).toBe(true);

    await settle(10_000);
    expect(screen.getByText('Send a new code in 20 s')).toBeTruthy();
    await fireEvent.press(resend());
    expect(mockRequest).toHaveBeenCalledTimes(1);

    await settle(20_000);
    expect(screen.getByText('Send a new code')).toBeTruthy();
    expect(resend().props.accessibilityState?.disabled).toBe(false);

    mockRequest.mockResolvedValue({ message: SENT_EMAIL, expiresIn: 600 });
    await fireEvent.press(resend());
    await waitFor(() => expect(mockRequest).toHaveBeenCalledTimes(2));
    expect(mockRequest).toHaveBeenLastCalledWith({ staffId: 'TEST0001', channel: 'email' });
    expect(await screen.findByTestId('forgot-sent-again')).toBeTruthy();
    // The wait starts again.
    expect(screen.getByText('Send a new code in 30 s')).toBeTruthy();
  });

  it('shows the wait on a lockout while checking the code (429)', async () => {
    await show();
    await toCodeStep();
    mockVerify.mockRejectedValueOnce(lockoutError(900));
    await fireEvent.changeText(screen.getByTestId('forgot-code'), '123450');
    expect(await screen.findByText('Too many tries. Try again in 15 minutes.')).toBeTruthy();
  });

  it('uses OtpBoxes: one-time-code autofill and a labelled input', async () => {
    await show();
    await toCodeStep();
    const input = screen.getByLabelText('6-digit code');
    expect(input.props.textContentType).toBe('oneTimeCode');
    expect(input.props.keyboardType).toBe('number-pad');
  });
});

describe('going back', () => {
  it('steps back from the code to the first step with the staff ID and channel kept', async () => {
    await show();
    await toCodeStep();
    await fireEvent.press(screen.getByLabelText('Back'));

    expect(await screen.findByLabelText('Staff ID')).toBeTruthy();
    expect(screen.getByLabelText('Staff ID').props.value).toBe('TEST0001');
    expect(screen.getByRole('radio', { name: 'Email' }).props.accessibilityState?.checked).toBe(true);
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('leaves the flow from the first step', async () => {
    await show();
    await fireEvent.press(screen.getByLabelText('Back to sign in'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('goes to the password form from the first step when there is nothing to go back to', async () => {
    mockRouter.canGoBack.mockReturnValue(false);
    await show();
    await fireEvent.press(screen.getByLabelText('Back to sign in'));
    expect(mockRouter.replace).toHaveBeenCalledWith('/(auth)/sign-in');
  });

  it('lets the Android back button step back through the flow', async () => {
    const add = jest.spyOn(BackHandler, 'addEventListener');
    await show();
    await toPasswordStep();
    const handler = add.mock.calls[add.mock.calls.length - 1][1] as () => boolean;
    let handled = false;
    await act(async () => {
      handled = handler();
    });
    expect(handled).toBe(true);
    expect(await screen.findByLabelText('Staff ID')).toBeTruthy();
    add.mockRestore();
  });
});
