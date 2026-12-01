/**
 * The guest list through the harness (acceptance 6): the date stepper, the occupancy card with count-up numerals, the search by
 * name or room, the rows, and the guest sheet with the ID photos (expo-image with the sign-in headers and the device header, and
 * `cachePolicy="none"`). A 502 says that Guest ID is not answering, and a 403 about the phone returns to the matching state.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { addDays, todayYmd, ymd } from '@/features/datetime/mvt';
import { secure } from '@/lib/storage';
import { apiError, createFakeServer, forbidden, renderWithApp } from '@/testing';

import { GateScreen } from '../screens/GateScreen';
import { GuestsScreen } from '../screens/GuestsScreen';
import { SECRET, installGuestIdRoutes, type GuestPortal } from '../testing/portal';

const CAPS = ['guest_id.access', 'guest_id.menu'];
const SECRET_NAME = 'guestIdDevice.TEST0001';
const STAFF_ID = 'TEST0001';

async function open(overrides: Partial<GuestPortal> = {}) {
  const server = createFakeServer();
  const portal = installGuestIdRoutes(server, { status: 'approved', ...overrides });
  await secure.set(SECRET_NAME, SECRET);
  const app = await renderWithApp(<GateScreen />, { session: 'admin', caps: CAPS, server });
  return { app, server, portal };
}

const row = (room: string) => screen.findByTestId(`guest-row-room:${room}`);

describe('the list', () => {
  it('shows one row per room, sorted by room number, with names, nationality, stay and VIP level', async () => {
    const { server } = await open();

    const first = await row('101');
    expect(within(first).getByText('Mr Test Alpha, Mrs Test Alpha')).toBeTruthy();
    expect(within(first).getByText('VIP 1')).toBeTruthy();
    expect(first).toHaveTextContent(/DE · Fri 20 Nov 2026 to Thu 31 Dec 2099/);
    expect(within(await row('102')).getByText('Ms Test Beta')).toBeTruthy();
    expect(within(await row('305')).getByText('Mr Test Gamma')).toBeTruthy();

    const ids = screen.getAllByTestId(/^guest-row-room:/).map((node) => node.props.testID);
    expect(ids).toEqual(['guest-row-room:101', 'guest-row-room:102', 'guest-row-room:305']);
    expect(screen.getByTestId('guest-id-count')).toHaveTextContent('3 rooms · 4 guests');

    // The list of the day, the occupancy of the day, from the person's own token and the device header.
    const today = todayYmd();
    expect(server.requests('GET /guest-id/guests')[0].query).toEqual({ date: today });
    expect(server.requests('GET /guest-id/occupancy')[0].query).toEqual({ date: today });
  });

  it('leaves out a guest who leaves today and one who is checked out, as the website does', async () => {
    await open({
      guests: {
        guests: [
          { room: '400', lastName: 'Leaving', departureDate: todayYmd() },
          { room: '401', lastName: 'Gone', status: 'CHECKED OUT', departureDate: '2020-01-01' },
          { room: '402', lastName: 'Staying', departureDate: '2099-12-31' },
        ],
      },
    });

    expect(await row('402')).toBeTruthy();
    expect(screen.queryByTestId('guest-row-room:400')).toBeNull();
    expect(screen.queryByTestId('guest-row-room:401')).toBeNull();
  });

  it('shows "—" for every value the remote did not send, and never fails', async () => {
    await open({ guests: [{ room: '500' }, { lastName: 5 }, 'not a guest', null] });

    const bare = await row('500');
    expect(within(bare).getByText('—')).toBeTruthy();
    expect(bare).toHaveTextContent(/— · —/);
    // A guest with no room is a row of its own, shown after the numbered rooms.
    expect(screen.getAllByTestId(/^guest-row-/)).toHaveLength(2);
  });

  it('says so when nobody is in the house', async () => {
    await open({ guests: { guests: [] } });
    expect(await screen.findByTestId('guest-id-empty')).toBeTruthy();
    expect(screen.getByText('No guests in the house')).toBeTruthy();
  });
});

describe('the date', () => {
  it('starts on today and steps one day at a time, asking the portal for each day', async () => {
    const { server } = await open();
    await row('101');
    const today = todayYmd();
    const tomorrow = ymd(addDays(today, 1));

    expect(screen.getByTestId('guest-id-date-title')).toHaveTextContent('Today');
    expect(screen.queryByTestId('guest-id-date-today')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Next day' }));

    await waitFor(() => expect(server.requests('GET /guest-id/guests').map((entry) => entry.query.date)).toEqual([today, tomorrow]));
    expect(server.requests('GET /guest-id/occupancy').map((entry) => entry.query.date)).toEqual([today, tomorrow]);
    expect(screen.getByTestId('guest-id-date-title')).toHaveTextContent('Tomorrow');

    await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }));
    expect(screen.getByTestId('guest-id-date-title')).toHaveTextContent('Yesterday');

    await fireEvent.press(screen.getByTestId('guest-id-date-today'));
    expect(screen.getByTestId('guest-id-date-title')).toHaveTextContent('Today');
  });
});

describe('the occupancy card', () => {
  it('counts up to the numbers of the day', async () => {
    await open();

    const percent = await screen.findByTestId('guest-id-occupancy-percent');
    // The screen reader gets the final number from the start; the digits count up to it.
    expect(percent.props.accessibilityLabel).toBe('Occupancy: 87%');
    await waitFor(() => expect(screen.getByTestId('guest-id-occupancy-percent')).toHaveTextContent('87%'), { timeout: 4000 });
    expect(screen.getByTestId('guest-id-occupancy-rooms')).toHaveTextContent('70 of 80 rooms occupied');
    expect(screen.getByTestId('guest-id-occupancy-adults').props.accessibilityLabel).toBe('Adults: 140');
    expect(screen.getByTestId('guest-id-occupancy-children').props.accessibilityLabel).toBe('Children: 12');
  });

  it('shows "—" for a number the remote did not send, and the list still works', async () => {
    await open({ occupancy: { occupancy: 'lots' } });

    expect(await row('101')).toBeTruthy();
    expect(screen.getByTestId('guest-id-occupancy-percent')).toHaveTextContent('—');
    expect(screen.getByTestId('guest-id-occupancy-adults')).toHaveTextContent('—');
  });

  it('says that the occupancy is not available when only that call fails, and still lists the guests', async () => {
    const { server } = await open();
    await row('101');
    server.failNext(apiError('upstream_failed', 'Guest ID is not answering right now. Try again.', 502), { match: 'GET /guest-id/occupancy' });

    await fireEvent.press(screen.getByRole('button', { name: 'Next day' }));

    expect(await screen.findByTestId('guest-id-occupancy-failed')).toBeTruthy();
    expect(screen.getByText("Occupancy isn't available right now.")).toBeTruthy();
    expect(await row('101')).toBeTruthy();
  });
});

describe('the search', () => {
  it('finds a guest by name or a room by number, and says when nothing matches', async () => {
    await open();
    await row('101');
    const search = screen.getByTestId('guest-id-search');

    await fireEvent.changeText(search, 'beta');
    await waitFor(() => expect(screen.queryByTestId('guest-row-room:101')).toBeNull());
    expect(screen.getByTestId('guest-row-room:102')).toBeTruthy();
    expect(screen.getByTestId('guest-id-count')).toHaveTextContent('1 room match');

    await fireEvent.changeText(search, '305');
    await waitFor(() => expect(screen.queryByTestId('guest-row-room:102')).toBeNull());
    expect(screen.getByTestId('guest-row-room:305')).toBeTruthy();

    await fireEvent.changeText(search, 'nobody');
    expect(await screen.findByTestId('guest-id-no-match')).toBeTruthy();

    await fireEvent.changeText(search, '');
    expect(await row('101')).toBeTruthy();
  });

  it('searches the guests already loaded, with no request of its own', async () => {
    const { server } = await open();
    await row('101');
    await fireEvent.changeText(screen.getByTestId('guest-id-search'), 'gamma');
    await screen.findByTestId('guest-row-room:305');
    expect(server.requests('GET /guest-id/guests')).toHaveLength(1);
  });
});

describe('the guest sheet', () => {
  it('opens a room with each guest and the ID photo loaded by expo-image with the headers and no cache', async () => {
    const { app, server } = await open();
    await fireEvent.press(await row('101'));

    const sheet = await screen.findByTestId('guest-sheet');
    expect(screen.getByText('Room 101')).toBeTruthy();
    expect(within(sheet).getByText('Mr Test Alpha')).toBeTruthy();
    expect(within(sheet).getByText('Mrs Test Alpha')).toBeTruthy();

    // The photo records of every day, asked for when the first sheet opens.
    await waitFor(() => expect(server.requests('GET /guest-id/photos')).toHaveLength(1));
    expect(server.requests('GET /guest-id/photos')[0].query).toEqual({ date: 'all' });
    expect(server.requests('GET /guest-id/photos')[0].headers['x-guestid-device']).toBe(SECRET);

    const photo = await screen.findByTestId('guest-photo-0');
    const source = photo.props.source as { uri: string; headers: Record<string, string> };
    expect(photo.props.cachePolicy).toBe('none');
    expect(source.uri).toMatch(/\/guest-id\/photo\?path=photos%2Ftest-alpha\.jpg$/);
    expect(source.uri).not.toContain(SECRET);
    expect(source.headers).toMatchObject({ Authorization: `Bearer ${app.token}`, 'X-GuestId-Device': SECRET });
    expect(photo.props.accessibilityLabel).toBe('ID photo of Mr Test Alpha');

    // The second guest has no photo on file.
    expect(within(screen.getByTestId('guest-sheet-guest-1')).getByText('No ID photo on file')).toBeTruthy();
  });

  it('finds a photo whose path has a space, encoded in the address', async () => {
    await open();
    await fireEvent.press(await row('102'));

    const photo = await screen.findByTestId('guest-photo-0');
    expect((photo.props.source as { uri: string }).uri).toMatch(/path=photos%2Ftest%20beta\.png$/);
  });

  it('shows a note instead of a broken picture when a photo does not load', async () => {
    await open();
    await fireEvent.press(await row('101'));
    const photo = await screen.findByTestId('guest-photo-0');

    await act(async () => {
      photo.props.onError();
    });

    expect(await screen.findByText('This photo is not available')).toBeTruthy();
  });

  it('says so, with Try again, when the photo records cannot be loaded', async () => {
    const { server, portal } = await open();
    portal.photos = null;
    server.failNext(apiError('server_error', 'Something went wrong on our side.', 500), { match: 'GET /guest-id/photos' });
    await fireEvent.press(await row('101'));

    expect(await screen.findByTestId('guest-sheet-photos-error')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(server.requests('GET /guest-id/photos')).toHaveLength(2));
  });

  it('does not ask for photos until a sheet is opened', async () => {
    const { server } = await open();
    await row('101');
    expect(server.requests('GET /guest-id/photos')).toHaveLength(0);
  });
});

describe('what goes wrong', () => {
  it('says "Guest ID is not answering right now" for a 502, and Try again loads the list', async () => {
    const { server, portal } = await open({ upstreamDown: true });

    expect(await screen.findByText('Guest ID is not answering right now')).toBeTruthy();
    expect(screen.queryByTestId('guest-row-room:101')).toBeNull();

    portal.upstreamDown = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await row('101')).toBeTruthy();
    expect(server.requests('GET /guest-id/guests')).toHaveLength(2);
  });

  it('shows the no-access card when the portal refuses the list for a reason that is not about the phone (403 forbidden)', async () => {
    const { server } = await open();
    await row('101');
    server.failNext(forbidden(), { match: 'GET /guest-id/guests' });

    await fireEvent.press(screen.getByRole('button', { name: 'Next day' }));

    expect(await screen.findByTestId('guest-id-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('guest-row-room:101')).toBeNull();
  });

  it('returns to Refused when the portal says the phone was revoked (403 device_revoked)', async () => {
    const { portal } = await open();
    await row('101');

    portal.status = 'revoked';
    await fireEvent.press(screen.getByRole('button', { name: 'Next day' }));

    expect(await screen.findByText('This phone no longer has access')).toBeTruthy();
    expect(screen.queryByTestId('guest-id-guests-screen')).toBeNull();
  });

  it('returns to Waiting when the portal says the phone is pending again (403 device_pending)', async () => {
    const { portal } = await open();
    await row('101');

    portal.status = 'pending';
    await fireEvent.press(screen.getByRole('button', { name: 'Next day' }));

    expect(await screen.findByText('Waiting for an Admin to approve this phone')).toBeTruthy();
  });

  it('returns to Register when the phone has lost its secret (403 device_required)', async () => {
    await open();
    await row('101');

    await secure.delete(SECRET_NAME);
    await fireEvent.press(screen.getByRole('button', { name: 'Next day' }));

    expect(await screen.findByText('Register this phone')).toBeTruthy();
  });

  it('says that the connection is needed when the phone goes offline before a day is loaded, and loads it when the connection is back', async () => {
    const { app } = await open();
    await row('101');

    await app.setOnline(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Next day' }));
    expect(await screen.findByTestId('guest-id-offline')).toBeTruthy();

    await app.setOnline(true);
    expect(await row('101')).toBeTruthy();
  });
});

describe('the device secret of the person', () => {
  it('asks the portal for nothing when this person has no secret on the phone, and never uses the secret of another person', async () => {
    const server = createFakeServer();
    installGuestIdRoutes(server, { status: 'approved' });
    // Another person's secret is on the phone; this person has none.
    await secure.set('guestIdDevice.TEST0002', SECRET);
    await renderWithApp(<GuestsScreen staffId={STAFF_ID} />, { session: 'admin', caps: CAPS, server });

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.queryByTestId('guest-row-room:101')).toBeNull();
    expect(server.requests('GET /guest-id/guests')).toHaveLength(0);
    for (const entry of server.requests()) expect(entry.headers['x-guestid-device']).toBeUndefined();
  });
});
