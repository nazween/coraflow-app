import React from 'react';
import { screen } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderWithApp } from '@/testing';

import { LogsHomeScreen } from '../screens/LogsHomeScreen';
import { SigninLogScreen } from '../screens/SigninLogScreen';
import { TrailScreen } from '../screens/TrailScreen';
import { UserLogScreen } from '../screens/UserLogScreen';
import { ADMIN_CAPS, installActivityLogRoutes, signinLog, trailEntry, userLog } from '../testing/fixtures';

const prevent = usePreventScreenCapture as unknown as jest.Mock;

beforeEach(() => {
  resetNetMonitor();
  prevent.mockClear();
});

function keysUsed(): string[] {
  return prevent.mock.calls.map((call) => String(call[0]));
}

describe('screenshots are blocked on every screen of the module', () => {
  it.each([
    ['the list of logs', <LogsHomeScreen key="a" />, 'activity-log-screen'],
    ['the user activity log', <UserLogScreen key="b" />, 'user-log-screen'],
    ['the sign-in log', <SigninLogScreen key="c" />, 'signin-log-screen'],
    ['the trail', <TrailScreen key="d" type="trip" id="12" />, 'trail-screen'],
    ['the trail of a subject that does not exist', <TrailScreen key="e" type="task" id="12" />, 'trail-screen'],
  ])('%s', async (_name, ui, testID) => {
    const server = createFakeServer();
    installActivityLogRoutes(server, { users: [userLog(1)], signins: [signinLog(1)], trails: { 'trip/12': [trailEntry(1)] } });
    await renderWithApp(ui, { session: 'admin', caps: ADMIN_CAPS, server });
    expect(await screen.findByTestId(testID)).toBeTruthy();
    expect(prevent).toHaveBeenCalled();
  });

  it('blocks them for a person without access too: the "no access" card is still a screen of the module', async () => {
    const server = createFakeServer();
    await renderWithApp(<UserLogScreen />, { session: 'employee', caps: ['me.access'], server });
    expect(await screen.findByTestId('user-log-forbidden')).toBeTruthy();
    expect(prevent).toHaveBeenCalled();
  });

  it('gives each mounted screen a key of its own, never the shared `default`', async () => {
    // Two screens of the module at once, as in the native stack: the list of logs with a log pushed over it.
    const server = createFakeServer();
    installActivityLogRoutes(server, { users: [userLog(1)] });
    await renderWithApp(
      <>
        <LogsHomeScreen />
        <UserLogScreen />
      </>,
      { session: 'admin', caps: ADMIN_CAPS, server },
    );
    await screen.findByTestId('user-log-screen');
    const keys = new Set(keysUsed());
    expect(keys.size).toBe(2);
    expect([...keys].every((key) => key.startsWith('activity_log:'))).toBe(true);
    expect(keys.has('default')).toBe(false);
  });
});
