/**
 * A change notice about a service charge makes the screens read again (acceptance 6: "The screen refetches on a service_charge notice"), through the
 * socket the way the relay sends it, with the real registry holding the module's own manifest. A manager's save on another phone or on the website
 * arrives as module `service_charge`, entity `charge`.
 */
import React from 'react';
import { act, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { fakeNotice, fakeSocket } from '@/testing';

import { ManageScreen } from '../screens/ManageScreen';
import { ServiceChargeScreen } from '../screens/ServiceChargeScreen';
import { EVERYONE_CAPS, MANAGER_CAPS, openScreen, patient, pinToday, quietNativeBits, reduceMotion, settle, unpinToday } from '../testing/open';
import type { ServiceChargePortal } from '../testing/portal';

jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

patient();

const SETTINGS = { realtime: { versions: true, socket: true, poll_seconds: 30, host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' } };
/** Real time passes in these tests: how long to let a notice that should do nothing arrive. */
const QUIET_MS = 250;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let restoreNativeBits: () => void = () => undefined;
let reduceMotionSpy: jest.SpyInstance | null = null;

beforeEach(() => {
  resetNetMonitor();
  pinToday();
  restoreNativeBits = quietNativeBits();
  reduceMotionSpy = reduceMotion();
});

afterEach(() => {
  restoreNativeBits();
  reduceMotionSpy?.mockRestore();
  reduceMotionSpy = null;
  unpinToday();
});

/** What the numeral shows right now. */
const amountText = () => String(screen.getByTestId('service-charge-amount').props.children);

/** Opens the Service charge screen with the socket live, and waits until its two reads have landed. */
async function live(options: { portal?: Partial<ServiceChargePortal> } = {}) {
  const opened = await openScreen(<ServiceChargeScreen />, { caps: EVERYONE_CAPS, settings: SETTINGS, noJitter: true, portal: options.portal });
  await screen.findByTestId('service-charge-months');
  const socket = fakeSocket(opened.app.me?.user.id ?? 0);
  await waitFor(() => expect(socket.exists).toBe(true));
  await act(async () => {
    socket.connect();
  });
  await waitFor(() => expect(socket.live).toBe(true));
  await settle(opened.app);
  return { ...opened, socket };
}

describe('the Service charge screen, on a notice about a charge', () => {
  it('reads the list and the first paint again, and shows the new amount', async () => {
    const { server, portal, socket } = await live();
    const list = server.requests('GET /service-charge').length;
    const current = server.requests('GET /service-charge/current').length;
    expect(amountText()).toBe('$1,500.50');

    portal.months[0].amount = 1600;
    socket.emit([fakeNotice('service_charge', 'charge', 100, 'updated')]);

    await waitFor(() => expect(server.requests('GET /service-charge').length).toBe(list + 1));
    await waitFor(() => expect(server.requests('GET /service-charge/current').length).toBe(current + 1));
    await waitFor(() => expect(amountText()).toBe('$1,600.00'));
    // A row holds several texts, so its words are matched in part.
    expect(screen.getByTestId('service-charge-month-100')).toHaveTextContent('$1,600.00', { exact: false });
  });

  it.each(['created', 'updated', 'deleted'])('is acted on whatever its action (%s): the phone reads again', async (action) => {
    const { server, socket } = await live();
    const list = server.requests('GET /service-charge').length;

    socket.emit([fakeNotice('service_charge', 'charge', 95, action)]);

    await waitFor(() => expect(server.requests('GET /service-charge').length).toBe(list + 1));
  });

  it('shows a month that a manager added on the website as the new hero', async () => {
    const { portal, socket } = await live();

    portal.months.push({ ...portal.months[0], id: 101, month: '2026-12', amount: 1650, notes: null });
    socket.emit([fakeNotice('service_charge', 'charge', 101, 'created')]);

    await waitFor(() => expect(screen.getByTestId('service-charge-hero-month')).toHaveTextContent('December 2026 · USD'));
    await waitFor(() => expect(amountText()).toBe('$1,650.00'));
    expect(await screen.findByTestId('service-charge-month-101')).toBeTruthy();
  });

  it('shows the empty state when every month was deleted elsewhere', async () => {
    const { portal, socket } = await live();

    portal.months.length = 0;
    socket.emit([fakeNotice('service_charge', 'charge', 100, 'deleted')]);

    expect(await screen.findByTestId('service-charge-empty')).toBeTruthy();
    expect(screen.queryByTestId('service-charge-hero')).toBeNull();
  });

  it('reads once for a burst of notices', async () => {
    const { server, socket } = await live();
    const list = server.requests('GET /service-charge').length;

    socket.emit([fakeNotice('service_charge', 'charge', 100, 'updated'), fakeNotice('service_charge', 'charge', 99, 'deleted')]);
    await waitFor(() => expect(server.requests('GET /service-charge').length).toBe(list + 1));
    await wait(QUIET_MS);

    expect(server.requests('GET /service-charge').length).toBe(list + 1);
  });

  it('is left alone by a notice of another module', async () => {
    const { server, socket, app } = await live();
    const list = server.requests('GET /service-charge').length;

    socket.emit([fakeNotice('exit_pass', 'pass', 12, 'approved')]);
    await settle(app);
    await wait(QUIET_MS);

    expect(server.requests('GET /service-charge').length).toBe(list);
    expect(amountText()).toBe('$1,500.50');
  });
});

describe('the Manage screen, on a notice about a charge', () => {
  it('reads its page again and shows what another manager saved', async () => {
    const opened = await openScreen(<ManageScreen />, { session: 'admin', caps: MANAGER_CAPS, settings: SETTINGS, noJitter: true });
    await screen.findByTestId('service-charge-manage-row-100');
    const socket = fakeSocket(opened.app.me?.user.id ?? 0);
    await waitFor(() => expect(socket.exists).toBe(true));
    await act(async () => {
      socket.connect();
    });
    await waitFor(() => expect(socket.live).toBe(true));
    await settle(opened.app);
    const pages = opened.server.requests('GET /admin/service-charge').length;

    opened.portal.months[0].amount = 1700;
    socket.emit([fakeNotice('service_charge', 'charge', 100, 'updated')]);

    await waitFor(() => expect(opened.server.requests('GET /admin/service-charge').length).toBe(pages + 1));
    await waitFor(() => expect(screen.getByTestId('service-charge-manage-row-100')).toHaveTextContent('$1,700.00', { exact: false }));
  });
});
