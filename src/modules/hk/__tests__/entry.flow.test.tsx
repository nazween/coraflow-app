/**
 * `/m/hk` routes by capability (acceptance 2 and 11): an admin goes on to /m/hk/admin, a Minibar attendant to /m/hk/minibar, a room
 * attendant sees My rooms, and a person with none of the three sees the forbidden state. Also through the real route file.
 */
import React from 'react';
import { configure, act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { ADMIN_CAPS, ATTENDANT_CAPS, MINIBAR_CAPS, openHk, quietNativeBits, resetHkState } from '../rooms/testing/open';
import { entryTarget, HkEntryScreen } from '../rooms/HkEntryScreen';
import { installHkRoutes } from '../rooms/testing/portal';

configure({ asyncUtilTimeout: 6000 });

beforeEach(() => {
  resetNetMonitor();
  resetHkState();
  quietNativeBits();
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('which screen the capabilities lead to', () => {
  it('admin first, then the Minibar attendant, then rooms, otherwise none', () => {
    expect(entryTarget({ admin: true, minibarAttendant: false, rooms: true })).toBe('admin');
    expect(entryTarget({ admin: true, minibarAttendant: true, rooms: true })).toBe('admin');
    expect(entryTarget({ admin: false, minibarAttendant: true, rooms: false })).toBe('minibar');
    expect(entryTarget({ admin: false, minibarAttendant: false, rooms: true })).toBe('rooms');
    expect(entryTarget({ admin: false, minibarAttendant: false, rooms: false })).toBe('none');
  });
});

describe('<HkEntryScreen />', () => {
  it('sends an admin on to /m/hk/admin and reads no rooms', async () => {
    const { app, server } = await openHk(<HkEntryScreen />, { session: 'admin', caps: ADMIN_CAPS, settle: false });
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/hk/admin'));
    expect(screen.queryByTestId('hk-screen')).toBeNull();
    expect(server.requests('GET /housekeeping/rooms')).toHaveLength(0);
  });

  it('sends a Minibar attendant on to /m/hk/minibar', async () => {
    const { app } = await openHk(<HkEntryScreen />, { caps: MINIBAR_CAPS, settle: false });
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/hk/minibar'));
    expect(screen.queryByTestId('hk-screen')).toBeNull();
  });

  it('an admin who also holds the Minibar role still gets the admin board', async () => {
    const { app } = await openHk(<HkEntryScreen />, { session: 'admin', caps: [...ADMIN_CAPS, 'hk.minibar_attendant'], settle: false });
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/hk/admin'));
    expect(app.router?.replace).not.toHaveBeenCalledWith('/m/hk/minibar');
  });

  it('shows My rooms to a room attendant, and goes nowhere', async () => {
    const { app } = await openHk(<HkEntryScreen />);
    expect(await screen.findByTestId('hk-list')).toBeTruthy();
    expect(screen.getByText('My rooms')).toBeTruthy();
    expect(app.router?.replace).not.toHaveBeenCalledWith('/m/hk/admin');
    expect(app.router?.replace).not.toHaveBeenCalledWith('/m/hk/minibar');
  });

  it('shows the forbidden state to a person with none of the three, and asks the portal for nothing', async () => {
    const { server } = await openHk(<HkEntryScreen />, { caps: ['hk.access', 'hk.menu'], settle: false });
    expect(await screen.findByTestId('hk-no-access')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(server.requests(/housekeeping/)).toHaveLength(0);
  });

  it("passes a log reminder's slot on to My rooms", async () => {
    const { server } = await openHk(<HkEntryScreen remind="evening" />, {
      portal: { remind: { slot: 'evening', rooms: ['103'], cutoff: '22:00', closed: false } },
    });
    expect(await screen.findByTestId('hk-reminder')).toBeTruthy();
    expect(server.requests('GET /housekeeping/rooms')[0].query).toMatchObject({ remind: 'evening' });
  });

  it('ignores a remind that is not a service', async () => {
    const { server } = await openHk(<HkEntryScreen remind="lunch" />);
    await screen.findByTestId('hk-list');
    expect(server.requests('GET /housekeeping/rooms')[0].query).not.toHaveProperty('remind');
  });
});

describe('/m/hk through the real routes', () => {
  async function go(href: string) {
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.push(href as never);
    });
  }

  function portalServer() {
    const server = createFakeServer();
    installHkRoutes(server);
    return server;
  }

  it("opens as an admin (the Admin Home's housekeeping card opens /m/hk) and lands on /m/hk/admin", async () => {
    const app: RoutedHarness = await renderApp({ session: 'admin', caps: ADMIN_CAPS, server: portalServer(), manifests: [manifest] });
    await go('/m/hk');
    await waitFor(() => expect(app.pathname()).toBe('/m/hk/admin'));
  });

  it('opens as a room attendant on My rooms', async () => {
    const app: RoutedHarness = await renderApp({ session: 'employee', caps: ATTENDANT_CAPS, server: portalServer(), manifests: [manifest] });
    await go('/m/hk');
    expect(app.pathname()).toBe('/m/hk');
    expect(await screen.findByTestId('hk-list')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('hk-room-101-head'));
    expect(await screen.findByTestId('hk-room-101-body')).toBeTruthy();
  });

  it('opens with ?remind=morning (a log reminder push) and shows the reminder', async () => {
    const server = createFakeServer();
    installHkRoutes(server, { remind: { slot: 'morning', rooms: ['101', '102'], cutoff: '17:00', closed: false } });
    await renderApp({ session: 'employee', caps: ATTENDANT_CAPS, server, manifests: [manifest] });
    await go('/m/hk?remind=morning');
    expect(await screen.findByTestId('hk-reminder')).toBeTruthy();
    expect(screen.getByText('2 rooms are still to log by 17:00. They are outlined below.')).toBeTruthy();
    expect(server.requests('GET /housekeeping/rooms')[0].query).toMatchObject({ remind: 'morning' });
  });

  it('shows the forbidden state at /m/hk to a person with no housekeeping rights', async () => {
    await renderApp({ session: 'employee', caps: ['hk.access'], server: portalServer(), manifests: [manifest] });
    await go('/m/hk');
    expect(await screen.findByTestId('hk-no-access')).toBeTruthy();
  });
});
