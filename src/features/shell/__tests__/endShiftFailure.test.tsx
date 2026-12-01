/**
 * Review finding: when End shift cannot remove the token (the wipe rejects), the person is still signed in. The button
 * must say so and stay usable, never fail silently: on a shared gate phone the guard would otherwise walk away
 * believing the shift had ended.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { confirm } from '@/ui/overlays/confirm';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { END_SHIFT_FAILED_MESSAGE, EndShiftButton } from '../EndShiftButton';

const mockEndShift = jest.fn();
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth'),
  endShift: (...args: unknown[]) => mockEndShift(...args),
  useIsSharedDevice: () => true,
}));
jest.mock('@/lib/outbox', () => ({
  ...jest.requireActual('@/lib/outbox'),
  useOutbox: () => ({ pending: 0 }),
}));
jest.mock('@/ui/overlays/confirm', () => ({ confirm: jest.fn() }));

const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

beforeEach(() => {
  jest.clearAllMocks();
  resetToasts();
  (confirm as jest.Mock).mockResolvedValue(true);
});

afterEach(() => resetToasts());

describe('End shift that could not finish', () => {
  it('tells the person they are still signed in, and the button can be pressed again', async () => {
    mockEndShift.mockRejectedValueOnce(new Error('The token could not be removed.'));
    await render(<EndShiftButton />);
    await fireEvent.press(screen.getByTestId('end-shift'));
    await flush();

    expect(mockEndShift).toHaveBeenCalledTimes(1);
    expect(toastStore.get().current).toMatchObject({ message: END_SHIFT_FAILED_MESSAGE, tone: 'danger' });
    expect(END_SHIFT_FAILED_MESSAGE).toBe("We couldn't sign you out. Try again.");

    mockEndShift.mockResolvedValueOnce('signed_out');
    await fireEvent.press(screen.getByTestId('end-shift'));
    await flush();
    expect(mockEndShift).toHaveBeenCalledTimes(2);
  });

  it('says nothing when it worked', async () => {
    mockEndShift.mockResolvedValueOnce('signed_out');
    await render(<EndShiftButton />);
    await fireEvent.press(screen.getByTestId('end-shift'));
    await flush();
    expect(mockEndShift).toHaveBeenCalledTimes(1);
    expect(toastStore.get().current).toBeNull();
  });
});
