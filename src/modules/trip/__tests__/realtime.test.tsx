/**
 * A trip notice from the relay: the list and the open trip are read again, and a trip that a join has just filled shows "Full" on
 * every phone without anybody pulling to refresh. The relay is the fake socket.
 */
import { act, configure, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { fakeNotice, fakeSocket, type ScreenHarness } from '@/testing';

import { openDetail, openUpcoming } from '../testing/open';
import { detail, person } from '../testing/portal';

// A busy machine (several agents at once) answers slowly: wait longer than the default second before giving up.
configure({ asyncUtilTimeout: 4000 });

// The app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

const RELAY = { host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' };
const WITH_SOCKET = { realtime: { versions: true, socket: true, poll_seconds: 30, ...RELAY } };

beforeEach(() => resetNetMonitor());

async function goLive(app: ScreenHarness) {
  const socket = fakeSocket(app.me?.user.id ?? 0);
  await waitFor(() => expect(socket.exists).toBe(true));
  await act(async () => {
    socket.connect();
  });
  await waitFor(() => expect(socket.live).toBe(true));
  return socket;
}

describe('a trip notice', () => {
  it('reads the list again: a trip that the last place filled shows "Full"', async () => {
    const { app, portal } = await openUpcoming({
      trips: [detail({ id: 1, max_participants: 3, staff: [{ person: person(2) }, { person: person(3) }] })],
      settings: WITH_SOCKET,
      noJitter: true,
    });
    await screen.findByTestId('trip-card-1');
    expect(screen.queryByTestId('trip-card-1-pills-full')).toBeNull();
    const socket = await goLive(app);

    // Somebody else takes the last place: everybody hears it, because every card shows the places left.
    portal.trips[0].staff.push({ person: person(4) });
    portal.trips[0].participants_count = 3;
    portal.trips[0].seats_left = 0;
    await act(async () => {
      socket.emit([fakeNotice('trip', 'trip', 1, 'joined')]);
    });

    expect(await screen.findByTestId('trip-card-1-pills-full')).toBeTruthy();
    expect(screen.getByText('3 of 3 places taken', { includeHiddenElements: true })).toBeTruthy();
  });

  it('reads the open trip and its people again', async () => {
    const { app, portal, server } = await openDetail(1, { trips: [detail({ id: 1, max_participants: 10 })], settings: WITH_SOCKET, noJitter: true });
    await screen.findByText('2 of 10 places taken', { includeHiddenElements: true });
    const socket = await goLive(app);
    const reads = server.requests('GET /trips/:id').length;

    portal.trips[0].staff.push({ person: person(9) });
    portal.trips[0].participants_count = 3;
    portal.trips[0].seats_left = 7;
    await act(async () => {
      socket.emit([fakeNotice('trip', 'trip', 1, 'participants_changed')]);
    });

    expect(await screen.findByText('3 of 10 places taken', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('Sample Person 9')).toBeTruthy();
    expect(server.requests('GET /trips/:id').length).toBeGreaterThan(reads);
  });

  it('takes a trip that was cancelled off the list', async () => {
    const { app, portal } = await openUpcoming({
      trips: [detail({ id: 1, name: 'First trip' }), detail({ id: 2, name: 'Second trip' })],
      settings: WITH_SOCKET,
      noJitter: true,
    });
    await screen.findByText('Second trip');
    const socket = await goLive(app);

    portal.trips[1].status = 'cancelled';
    await act(async () => {
      socket.emit([fakeNotice('trip', 'trip', 2, 'updated')]);
    });

    await waitFor(() => expect(screen.queryByText('Second trip')).toBeNull());
    expect(screen.getByText('First trip')).toBeTruthy();
  });

  it('does not read a trip that is not on screen: another trip\'s notice leaves this one alone', async () => {
    const { app, server } = await openDetail(1, { trips: [detail({ id: 1 }), detail({ id: 2 })], settings: WITH_SOCKET, noJitter: true });
    await screen.findByTestId('trip-detail-join-card');
    const socket = await goLive(app);
    const reads = server.requests('GET /trips/:id').length;

    await act(async () => {
      socket.emit([fakeNotice('trip', 'trip', 2, 'updated')]);
    });
    await act(async () => undefined);

    expect(server.requests('GET /trips/:id').length).toBe(reads);
  });
});
