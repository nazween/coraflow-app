import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { SCHEMES, flat, renderThemed, themed } from '@/ui/primitives/testing';

import { OfflineBanner, offlineCopy } from '../OfflineBanner';

describe('offlineCopy', () => {
  it('says how many changes are waiting, in the singular and the plural', () => {
    expect(offlineCopy('offline', 1).title).toBe('Offline · 1 change waiting');
    expect(offlineCopy('offline', 3).title).toBe('Offline · 3 changes waiting');
    expect(offlineCopy('syncing', 2).title).toBe('Sending 2 changes');
    expect(offlineCopy('syncing', 1).title).toBe('Sending 1 change');
  });

  it('says when the saved data is from, and otherwise just that the phone is offline', () => {
    expect(offlineCopy('offline', 0, '09:12').title).toBe('Offline · saved 09:12');
    expect(offlineCopy('offline', 0).title).toBe('Offline');
  });

  it('offers the retry only as the small line when there is nothing waiting', () => {
    expect(offlineCopy('offline', 0, undefined, true).message).toBe('Tap to try again');
    expect(offlineCopy('offline', 2, undefined, true).message).toMatch(/send when you're back online/);
  });

  it('treats a negative or fractional count as a whole number from zero', () => {
    expect(offlineCopy('offline', -4).title).toBe('Offline');
    expect(offlineCopy('offline', 2.9).title).toBe('Offline · 2 changes waiting');
  });
});

describe.each(SCHEMES)('OfflineBanner in %s', (scheme, colors) => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('renders nothing while online with nothing waiting', async () => {
    await renderThemed(<OfflineBanner status="online" />, { scheme });
    expect(screen.queryByTestId('offline-banner')).toBeNull();
  });

  it('shows the warn banner with the pending count when offline', async () => {
    await renderThemed(<OfflineBanner status="offline" pendingCount={3} />, { scheme });
    expect(screen.getByText('Offline · 3 changes waiting')).toBeTruthy();
    expect(flat(screen.getByTestId('offline-banner').props.style).backgroundColor).toBe(colors.sand);
  });

  it('is a button that retries only when onRetry is given', async () => {
    const onRetry = jest.fn();
    await renderThemed(<OfflineBanner status="offline" onRetry={onRetry} />, { scheme });
    const button = screen.getByRole('button', { name: /Offline/ });
    expect(button.props.accessibilityHint).toBe('Tries to reconnect');
    await fireEvent.press(button);
    expect(onRetry).toHaveBeenCalledTimes(1);
    await screen.unmount();

    await renderThemed(<OfflineBanner status="offline" />, { scheme });
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows sending, with a spinner, when online but changes are still waiting', async () => {
    await renderThemed(<OfflineBanner status="online" pendingCount={2} />, { scheme });
    expect(screen.getByText('Sending 2 changes')).toBeTruthy();
    expect(screen.getByTestId('spinner', { includeHiddenElements: true })).toBeTruthy();
  });

  it('shows the teal banner when everything has been sent', async () => {
    await renderThemed(<OfflineBanner status="synced" />, { scheme });
    expect(screen.getByText('Back online')).toBeTruthy();
    expect(flat(screen.getByTestId('offline-banner').props.style).backgroundColor).toBe(colors.tealTint);
  });

  it('goes away when the phone comes back and nothing is waiting', async () => {
    const view = await renderThemed(<OfflineBanner status="offline" pendingCount={1} />, { scheme });
    expect(screen.getByText('Offline · 1 change waiting')).toBeTruthy();
    await view.rerender(themed(<OfflineBanner status="online" pendingCount={0} />, { scheme }));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(screen.queryByTestId('offline-banner')).toBeNull();
  });

  it('does not make a synced or syncing banner a button', async () => {
    await renderThemed(<OfflineBanner status="syncing" pendingCount={1} onRetry={jest.fn()} />, { scheme });
    expect(screen.queryByRole('button')).toBeNull();
  });
});
