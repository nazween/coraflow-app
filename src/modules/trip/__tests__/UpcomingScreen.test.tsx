/**
 * The upcoming trips (TRIP-01) through the harness against a stand-in portal: the card (date block, name, place, Maldives times,
 * places taken), its states (Joined, Full), the states of a list screen, refresh, a notice from the relay and the way to a trip.
 */
import { StyleSheet } from 'react-native';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import { apiError, createFakeServer, createTestQueryClient, fakeNotice, ok } from '@/testing';

import { tripListKey, tripNoticeKeys } from '../keys';
import { parseTrip } from '../schemas';
import { EMPTY_TITLE } from '../screens/UpcomingScreen';
import { leftInset } from '../testing/inset';
import { openUpcoming } from '../testing/open';
import { ME, MON_18, SAT_9, asTrip, detail, person } from '../testing/portal';

// A busy machine (several agents at once) answers slowly: wait longer than the default second before giving up.
configure({ asyncUtilTimeout: 4000 });

const HIDDEN = { includeHiddenElements: true } as const;

beforeEach(() => resetNetMonitor());


describe('the cards', () => {
  it('shows the date block, the name, the place, when it leaves and comes back, and the places taken', async () => {
    await openUpcoming({ trips: [detail({ id: 1, name: 'Sandbank picnic', participants_count: 12, max_participants: 20, staff: [{ person: person(2) }] })] });

    const card = await screen.findByTestId('trip-card-1');
    const date = within(screen.getByTestId('trip-card-1-date', HIDDEN));
    expect(date.getByText('14', HIDDEN)).toBeTruthy();
    expect(date.getByText('MAR', HIDDEN)).toBeTruthy();
    expect(within(card).getByText('Sandbank picnic')).toBeTruthy();
    expect(within(card).getByText('Sample Sandbank')).toBeTruthy();
    expect(within(card).getByText('Leaves Sat 14 Mar, 09:00 · Back 17:30')).toBeTruthy();
    expect(within(card).getByText('12 of 20 places taken', { includeHiddenElements: true })).toBeTruthy();
  });

  it('writes a return on another day with its day', async () => {
    await openUpcoming({ trips: [detail({ id: 1, departure_at: SAT_9, return_at: MON_18 })] });
    expect(await screen.findByText('Leaves Sat 14 Mar, 09:00 · Back Mon 16 Mar, 18:00')).toBeTruthy();
  });

  it('shows the times in Maldives time whatever offset the server wrote', async () => {
    // 20:30 UTC on Saturday is 01:30 on Sunday in Maldives; 07:00 UTC is 12:00.
    await openUpcoming({ trips: [detail({ id: 1, departure_at: '2099-03-14T20:30:00Z', return_at: '2099-03-15T07:00:00Z' })] });
    expect(await screen.findByText('Leaves Sun 15 Mar, 01:30 · Back 12:00')).toBeTruthy();
    expect(within(screen.getByTestId('trip-card-1-date', HIDDEN)).getByText('15', HIDDEN)).toBeTruthy();
  });

  it('has a progress bar for the places, with its words for a screen reader', async () => {
    await openUpcoming({ trips: [detail({ id: 1, participants_count: 5, max_participants: 20, staff: [] })] });
    await screen.findByTestId('trip-card-1');

    const bar = screen.getByTestId('trip-card-1-seats-bar');
    expect(bar.props.accessibilityRole).toBe('progressbar');
    expect(bar.props.accessibilityLabel).toBe('Places taken');
    expect(bar.props.accessibilityValue).toMatchObject({ now: 25, text: '5 of 20 places taken' });
  });

  it('reads as one sentence to a screen reader, with the statuses at the end', async () => {
    await openUpcoming({ trips: [detail({ id: 1, max_participants: 2, staff: [{ person: person(2) }, { person: ME }] })] });
    const card = await screen.findByTestId('trip-card-1');
    expect(card.props.accessibilityRole).toBe('button');
    expect(card.props.accessibilityLabel).toBe(
      'Sandbank picnic, Leaves Sat 14 Mar, 09:00, Back 17:30, Sample Sandbank, 2 of 2 places taken, Joined, Full',
    );
  });

  it('is at least 84 points high, so it is a comfortable target', async () => {
    await openUpcoming({ trips: [detail({ id: 1 })] });
    const card = await screen.findByTestId('trip-card-1');
    const styles = [card.props.style].flat(3).filter(Boolean);
    expect(Object.assign({}, ...styles).minHeight).toBeGreaterThanOrEqual(84);
  });
});

describe('the statuses of a card', () => {
  it('shows "Joined" when the person is on the trip, and not "Full" while a place is left', async () => {
    await openUpcoming({ trips: [detail({ id: 1, staff: [{ person: person(2) }, { person: ME }] })] });
    await screen.findByTestId('trip-card-1');
    expect(screen.getByTestId('trip-card-1-pills-joined')).toBeTruthy();
    expect(screen.getByText('Joined')).toBeTruthy();
    expect(screen.queryByTestId('trip-card-1-pills-full')).toBeNull();
  });

  it('shows "Full" when no place is left, and not "Joined" for a person who is not on it', async () => {
    await openUpcoming({
      trips: [detail({ id: 1, max_participants: 2, can: { join: false, leave: false, manage: false, roll_call: false }, staff: [{ person: person(2) }, { person: person(3) }] })],
    });
    await screen.findByTestId('trip-card-1');
    expect(screen.getByTestId('trip-card-1-pills-full')).toBeTruthy();
    expect(screen.getByText('Full')).toBeTruthy();
    expect(screen.getByText('2 of 2 places taken', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('trip-card-1-pills-joined')).toBeNull();
  });

  it('shows both when the person holds one of the last places', async () => {
    await openUpcoming({ trips: [detail({ id: 1, max_participants: 1, staff: [{ person: ME }] })] });
    await screen.findByTestId('trip-card-1');
    expect(screen.getByText('Joined')).toBeTruthy();
    expect(screen.getByText('Full')).toBeTruthy();
  });

  it('shows no pill for a trip that is open with places left', async () => {
    await openUpcoming({ trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-card-1');
    expect(screen.queryByTestId('trip-card-1-pills')).toBeNull();
  });

  it('shows "Under way" for a trip that has left but is not back yet', async () => {
    await openUpcoming({ trips: [detail({ id: 1, departed: true })] });
    await screen.findByTestId('trip-card-1');
    expect(screen.getByText('Under way')).toBeTruthy();
  });

  it('does not use colour alone: every pill has its word', async () => {
    await openUpcoming({ trips: [detail({ id: 1, max_participants: 1, staff: [{ person: ME }] })] });
    await screen.findByTestId('trip-card-1');
    expect(within(screen.getByTestId('trip-card-1-pills-joined')).getByText('Joined')).toBeTruthy();
    expect(within(screen.getByTestId('trip-card-1-pills-full')).getByText('Full')).toBeTruthy();
  });
});

describe('the order and the paging', () => {
  it('keeps the order of the server', async () => {
    await openUpcoming({ trips: [detail({ id: 3, name: 'Third trip' }), detail({ id: 1, name: 'First trip' }), detail({ id: 2, name: 'Second trip' })] });
    await screen.findByText('Third trip');
    const ids = screen.queryAllByTestId(/^trip-card-\d+$/).map((node) => node.props.testID);
    expect(ids).toEqual(['trip-card-3', 'trip-card-1', 'trip-card-2']);
  });

  it('leaves a trip it cannot read out, and shows the rest', async () => {
    const server = createFakeServer();
    server.get('/trips', ok([{ nonsense: true }, { ...detail({ id: 2 }) }], { next_cursor: null, has_more: false }));
    await openUpcoming({ server, routes: false });
    expect(await screen.findByTestId('trip-card-2')).toBeTruthy();
    expect(screen.queryAllByTestId(/^trip-card-\d+$/)).toHaveLength(1);
  });
});

describe('the states of a list screen', () => {
  it('shows skeleton rows while the list loads', async () => {
    const server = createFakeServer();
    server.get('/trips', () => new Promise(() => undefined));
    await openUpcoming({ server, routes: false });
    expect(await screen.findByTestId('trip-list-skeleton')).toBeTruthy();
  });

  it('says "No trips are planned right now." for an empty list', async () => {
    await openUpcoming({ trips: [] });
    expect(await screen.findByText(EMPTY_TITLE)).toBeTruthy();
    expect(EMPTY_TITLE).toBe('No trips are planned right now.');
  });

  it('shows "Try again" when the list cannot be read, and reads it again on the press', async () => {
    const server = createFakeServer();
    let calls = 0;
    server.get('/trips', () => {
      calls += 1;
      return calls === 1 ? apiError('server_error', 'Something went wrong.', 500) : ok([detail({ id: 1 })], { next_cursor: null, has_more: false });
    });
    await openUpcoming({ server, routes: false });

    const retry = await screen.findByText('Try again', {}, { timeout: 8000 });
    await fireEvent.press(retry);
    expect(await screen.findByTestId('trip-card-1')).toBeTruthy();
  });

  it('shows the "no access" card for a person without trip.access, and asks the server for nothing', async () => {
    const { server } = await openUpcoming({ trips: [detail({ id: 1 })], caps: ['trip.menu'] });
    expect(await screen.findByTestId('trip-forbidden')).toBeTruthy();
    expect(server.requests('GET /trips')).toHaveLength(0);
  });

  it('draws that card under the bar, not behind it, and in the 16 pt gutter', async () => {
    await openUpcoming({ trips: [detail({ id: 1 })], caps: ['trip.menu'] });
    const card = await screen.findByTestId('trip-forbidden');
    expect(leftInset(card)).toBe(16);
    // The default scroll mode pads the content under the floating bar; the list mode would leave it at 0.
    const content = StyleSheet.flatten(screen.getByTestId('screen-scroll').props.contentContainerStyle) as { paddingTop?: number };
    expect(content.paddingTop ?? 0).toBeGreaterThan(0);
  });

  it('says "Finished", not "Under way", on a card of a trip that has come back', async () => {
    await openUpcoming({ trips: [detail({ id: 1, departed: true, returned: true })] });
    const card = await screen.findByTestId('trip-card-1');
    expect(screen.getByTestId('trip-card-1-pills-finished')).toBeTruthy();
    expect(screen.queryByText('Under way')).toBeNull();
    expect(card.props.accessibilityLabel).toMatch(/, Finished$/);
  });

  it('shows the "no access" card when the server says 403', async () => {
    const server = createFakeServer();
    server.get('/trips', apiError('forbidden', 'No access.', 403));
    await openUpcoming({ server, routes: false });
    expect(await screen.findByTestId('trip-list-forbidden')).toBeTruthy();
  });

  it('asks for the upcoming list, and nothing else', async () => {
    const { server } = await openUpcoming({ trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-card-1');
    const [asked] = server.requests('GET /trips');
    expect(asked.query.scope).toBe('upcoming');
  });

  it('reads the list again on pull to refresh', async () => {
    const { server, portal } = await openUpcoming({ trips: [detail({ id: 1, name: 'First trip' })] });
    await screen.findByText('First trip');
    portal.trips.push(detail({ id: 2, name: 'Second trip' }));

    await act(async () => {
      screen.getByTestId('trip-list').props.refreshControl.props.onRefresh();
    });

    expect(await screen.findByText('Second trip')).toBeTruthy();
    expect(server.requests('GET /trips').length).toBeGreaterThanOrEqual(2);
  });
});

describe('opening a trip', () => {
  it('goes to /m/trip/<id> on a press of the card', async () => {
    const { app } = await openUpcoming({ trips: [detail({ id: 7, name: 'Island walk' })] });
    await fireEvent.press(await screen.findByTestId('trip-card-7'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/trip/7');
  });

  it('goes back to where it was opened from', async () => {
    const { app } = await openUpcoming({ trips: [] });
    await screen.findByText(EMPTY_TITLE);
    await fireEvent.press(screen.getByLabelText('Back'));
    expect((app.router?.back.mock.calls.length ?? 0) + (app.router?.replace.mock.calls.length ?? 0)).toBeGreaterThan(0);
  });
});

describe('realtime and offline', () => {
  it('shows a trip that was cancelled by the next read: the list follows the server', async () => {
    const { portal, app } = await openUpcoming({ trips: [detail({ id: 1, name: 'First trip' }), detail({ id: 2, name: 'Second trip' })] });
    await screen.findByText('Second trip');

    portal.trips[1].status = 'cancelled';
    // The relay's notice makes the list stale; the screen is mounted, so it is read again at once.
    await act(async () => {
      await invalidateForNotice(app.client, tripNoticeKeys({ ...fakeNotice('trip', 'trip', 2, 'updated') }));
    });

    await waitFor(() => expect(screen.queryByText('Second trip')).toBeNull());
    expect(screen.getByText('First trip')).toBeTruthy();
  });

  it('reads the saved list on a cold start without a connection, under the banner', async () => {
    const client = createTestQueryClient();
    const row = parseTrip(asTrip(detail({ id: 1, name: 'Saved trip' })))!;
    client.setQueryData(tripListKey('upcoming'), { pages: [{ data: [row], meta: { next_cursor: null } }], pageParams: [undefined] });
    const server = createFakeServer();
    server.get('/trips', () => new Promise(() => undefined));

    const app = await openUpcoming({ server, routes: false, client });
    await app.app.setOnline(false);

    expect(await screen.findByText('Saved trip')).toBeTruthy();
    expect(screen.getByTestId('offline-banner')).toBeTruthy();
    expect(screen.queryByTestId('trip-list-offline')).toBeNull();
  });

  it('keeps the saved list on screen under the offline banner', async () => {
    const { app } = await openUpcoming({ trips: [detail({ id: 1, name: 'First trip' })] });
    await screen.findByText('First trip');

    await app.setOnline(false);

    expect(await screen.findByText('First trip')).toBeTruthy();
    expect(screen.getByTestId('offline-banner')).toBeTruthy();
  });
});

describe('where it sits', () => {
  it('has "Trips" for a title', async () => {
    await openUpcoming({ trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-card-1');
    expect(screen.getAllByText('Trips').length).toBeGreaterThan(0);
  });
});
