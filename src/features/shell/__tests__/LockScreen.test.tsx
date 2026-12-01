import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { BackHandler } from 'react-native';

import { resetAuthForTests, useSessionStore } from '@/lib/auth/session';
import { confirm } from '@/ui/overlays/confirm';

import { LEAVE_FAILED_MESSAGE, LockScreen } from '../LockScreen';

const mockUnlock = jest.fn();
const mockSignOut = jest.fn();
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth'),
  unlockApp: (...args: unknown[]) => mockUnlock(...args),
  signOut: (...args: unknown[]) => mockSignOut(...args),
}));
jest.mock('@/ui/overlays/confirm', () => ({ confirm: jest.fn() }));

const result = (status: 'success' | 'failed' | 'cancelled' | 'unavailable', failures = 0) => ({
  status,
  failures,
  offerFallback: status === 'unavailable' || failures >= 3,
});

const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

beforeEach(() => {
  jest.clearAllMocks();
  resetAuthForTests();
  mockUnlock.mockResolvedValue(result('cancelled'));
  mockSignOut.mockResolvedValue('signed_out');
  useSessionStore.setState({ status: 'locked' });
});

describe('the lock screen', () => {
  it('opens the Face ID or fingerprint prompt as soon as it appears, once', async () => {
    await render(<LockScreen />);
    await flush();
    expect(mockUnlock).toHaveBeenCalledTimes(1);
  });

  it('greets the person by first name when it knows it', async () => {
    useSessionStore.setState({ user: { id: 1, staff_id: 'TEST0001', name: 'Test Person', role: 'Employee', department: null, position: null, avatar_url: '' } });
    await render(<LockScreen />);
    await flush();
    expect(screen.getByText('Welcome back, Test')).toBeTruthy();
  });

  it('shows a busy Unlock button while the prompt is open', async () => {
    let finish: (value: ReturnType<typeof result>) => void = () => undefined;
    mockUnlock.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    await render(<LockScreen />);
    expect(screen.getByTestId('lock-unlock').props.accessibilityState).toMatchObject({ busy: true });
    await act(async () => {
      finish(result('cancelled'));
    });
    expect(screen.getByTestId('lock-unlock').props.accessibilityState).toMatchObject({ busy: false });
  });

  it('a cancelled prompt leaves a plain Unlock button that asks again', async () => {
    await render(<LockScreen />);
    await flush();
    expect(screen.getByText('Unlock')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('lock-unlock'));
    await flush();
    expect(mockUnlock).toHaveBeenCalledTimes(2);
  });

  it('a prompt that did not recognise the person says so and offers Try again', async () => {
    mockUnlock.mockResolvedValue(result('failed', 1));
    await render(<LockScreen />);
    await flush();
    expect(screen.getByTestId('lock-message').props.children).toMatch(/didn't work/);
    expect(screen.getByText('Try again')).toBeTruthy();

    mockUnlock.mockResolvedValue(result('success'));
    await fireEvent.press(screen.getByTestId('lock-unlock'));
    await flush();
    expect(mockUnlock).toHaveBeenCalledTimes(2);
  });

  it('when biometrics cannot be used, it says so and the way out is still there', async () => {
    mockUnlock.mockResolvedValue(result('unavailable'));
    await render(<LockScreen />);
    await flush();
    expect(screen.getByTestId('lock-message').props.children).toMatch(/isn't available/);
    expect(screen.getByTestId('lock-leave')).toBeTruthy();
  });

  it('a prompt that throws counts as unavailable, never as a trap', async () => {
    mockUnlock.mockRejectedValue(new Error('native failure'));
    await render(<LockScreen />);
    await flush();
    expect(screen.getByTestId('lock-message').props.children).toMatch(/isn't available/);
  });

  it('swallows the Android back button, so the app under the lock is never shown', async () => {
    const remove = jest.fn();
    const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation(() => ({ remove }));
    const view = await render(<LockScreen />);
    await flush();
    expect(spy).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
    const handler = spy.mock.calls[0][1] as () => boolean;
    expect(handler()).toBe(true);
    await view.unmount();
    expect(remove).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('"Use PIN or password" is always there, at least 44 pt high, and signs out with the lock reason', async () => {
    await render(<LockScreen />);
    await flush();
    const leave = screen.getByTestId('lock-leave');
    expect(leave.props.accessibilityLabel).toBe('Use PIN or password');
    const style = Array.isArray(leave.props.style) ? Object.assign({}, ...leave.props.style.flat(Infinity).filter(Boolean)) : leave.props.style;
    expect(style.minHeight).toBeGreaterThanOrEqual(44);

    await fireEvent.press(leave);
    await flush();
    expect(mockSignOut).toHaveBeenCalledWith({ reason: 'lock' });
  });

  it('asks before it throws away changes that were not sent yet, and signs out for good only when told to', async () => {
    mockSignOut.mockResolvedValueOnce('needs_confirmation');
    (confirm as jest.Mock).mockResolvedValueOnce(true);
    await render(<LockScreen />);
    await flush();
    await fireEvent.press(screen.getByTestId('lock-leave'));
    await flush();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
    expect(mockSignOut).toHaveBeenLastCalledWith({ reason: 'lock', force: true });
  });

  it('says so, and lets the person try again, when the sign-out could not remove the token', async () => {
    mockSignOut.mockRejectedValueOnce(new Error('The token could not be removed.'));
    await render(<LockScreen />);
    await flush();
    await fireEvent.press(screen.getByTestId('lock-leave'));
    await flush();
    expect(screen.getByTestId('lock-leave-error').props.children).toBe(LEAVE_FAILED_MESSAGE);
    expect(LEAVE_FAILED_MESSAGE).toBe("We couldn't sign you out. Try again.");

    await fireEvent.press(screen.getByTestId('lock-leave'));
    await flush();
    expect(mockSignOut).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('lock-leave-error')).toBeNull();
  });

  it('says so too when the forced sign-out after "Leave without sending?" fails', async () => {
    mockSignOut.mockResolvedValueOnce('needs_confirmation').mockRejectedValueOnce(new Error('The token could not be removed.'));
    (confirm as jest.Mock).mockResolvedValueOnce(true);
    await render(<LockScreen />);
    await flush();
    await fireEvent.press(screen.getByTestId('lock-leave'));
    await flush();
    await flush();
    expect(screen.getByTestId('lock-leave-error')).toBeTruthy();
  });

  it('stays signed in when the person says no', async () => {
    mockSignOut.mockResolvedValueOnce('needs_confirmation');
    (confirm as jest.Mock).mockResolvedValueOnce(false);
    await render(<LockScreen />);
    await flush();
    await fireEvent.press(screen.getByTestId('lock-leave'));
    await flush();
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });
});
