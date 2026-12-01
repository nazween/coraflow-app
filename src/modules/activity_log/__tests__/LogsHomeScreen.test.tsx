import { fireEvent, screen } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderWithApp } from '@/testing';

import { LogsHomeScreen } from '../screens/LogsHomeScreen';
import { ADMIN_CAPS, SUPER_ADMIN_CAPS } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

describe('LogsHomeScreen', () => {
  it('lists the two logs, and opens each by route', async () => {
    const server = createFakeServer();
    const app = await renderWithApp(<LogsHomeScreen />, { session: 'admin', caps: ADMIN_CAPS, server });

    expect(await screen.findByText('User activity log')).toBeTruthy();
    expect(screen.getByText('Who was updated or deleted')).toBeTruthy();
    expect(screen.getByText('Sign-in log')).toBeTruthy();
    expect(screen.getByText('Sign-ins and sign-outs')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('activity-log-users'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/activity_log/users');
    await fireEvent.press(screen.getByTestId('activity-log-signins'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/activity_log/signins');
  });

  it('shows the same two logs to a Super Admin, who holds access but not the trail key', async () => {
    const server = createFakeServer();
    await renderWithApp(<LogsHomeScreen />, { session: 'admin', caps: SUPER_ADMIN_CAPS, server });
    expect(await screen.findByTestId('activity-log-users')).toBeTruthy();
    expect(screen.getByTestId('activity-log-signins')).toBeTruthy();
  });

  it('has no row for the trail: it is reached by route only', async () => {
    const server = createFakeServer();
    await renderWithApp(<LogsHomeScreen />, { session: 'admin', caps: ADMIN_CAPS, server });
    await screen.findByTestId('activity-log-users');
    expect(screen.queryByText(/trail/i)).toBeNull();
  });

  it('shows the no access state, with no log rows, without activity_log.access', async () => {
    const server = createFakeServer();
    await renderWithApp(<LogsHomeScreen />, { session: 'employee', caps: ['me.access'], server });
    expect(await screen.findByTestId('activity-log-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('activity-log-users')).toBeNull();
    expect(screen.queryByTestId('activity-log-signins')).toBeNull();
  });

  it('asks the server for nothing: it only links', async () => {
    const server = createFakeServer();
    await renderWithApp(<LogsHomeScreen />, { session: 'admin', caps: ADMIN_CAPS, server });
    await screen.findByTestId('activity-log-users');
    expect(server.requests().filter((request) => request.path.startsWith('/admin'))).toEqual([]);
  });

  it('blocks screenshots', async () => {
    const server = createFakeServer();
    await renderWithApp(<LogsHomeScreen />, { session: 'admin', caps: ADMIN_CAPS, server });
    await screen.findByTestId('activity-log-users');
    expect(usePreventScreenCapture).toHaveBeenCalled();
  });

  it('goes back to the Home tab when nothing is under it', async () => {
    const server = createFakeServer();
    const app = await renderWithApp(<LogsHomeScreen />, { session: 'admin', caps: ADMIN_CAPS, server });
    await fireEvent.press(await screen.findByRole('button', { name: 'Back' }));
    expect(app.router?.replace).toHaveBeenCalledWith('/(tabs)/home');
  });
});
