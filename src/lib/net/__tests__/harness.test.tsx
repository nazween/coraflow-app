/**
 * `useIsOnline()` and `requireOnline()` inside the app harness of `@/testing`: this is how a module screen test sees
 * them. The harness fakes NetInfo for every test; `resetNetMonitor()` in `beforeEach` makes the hook's shared monitor
 * listen to that test's fake instead of to the one a previous test left behind.
 */
import { screen } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';

import { renderWithApp } from '@/testing';

import { resetNetMonitor } from '../monitor';
import { requireOnline } from '../requireOnline';
import { useIsOnline } from '../useIsOnline';

beforeEach(() => {
  resetNetMonitor();
});

afterAll(() => {
  resetNetMonitor();
});

function Probe() {
  const online = useIsOnline();
  return <Text>{online ? 'connected' : 'not connected'}</Text>;
}

describe('the online guard inside renderWithApp', () => {
  it('follows the phone going offline and coming back', async () => {
    const app = await renderWithApp(<Probe />, { session: 'employee' });
    expect(screen.getByText('connected')).toBeTruthy();

    await app.setOnline(false);
    expect(await screen.findByText('not connected')).toBeTruthy();

    await app.setOnline(true);
    expect(await screen.findByText('connected')).toBeTruthy();
  });

  it('refuses an action while offline and allows it again online', async () => {
    const app = await renderWithApp(<Probe />, { session: 'employee' });
    const run = jest.fn();
    const toast = jest.fn();

    await app.setOnline(false);
    expect(requireOnline(run, { toast })).toBe(false);
    expect(toast).toHaveBeenCalledWith({ message: 'Needs a connection', tone: 'info' });

    await app.setOnline(true);
    expect(requireOnline(run, { toast })).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('gets a clean monitor in the next test (nothing is left from the offline one)', async () => {
    await renderWithApp(<Probe />, { session: 'employee' });
    expect(screen.getByText('connected')).toBeTruthy();
  });
});
