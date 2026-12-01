/**
 * Who is on a trip (TRIP-05): staff with their department and guests with their organisation, in two sections, with the total.
 * Names and departments only: no phone number is shown, whatever the server sent.
 */
import { act, configure, fireEvent, screen, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, ok } from '@/testing';

import { guestRows, totalLine } from '../screens/ParticipantsScreen';
import { leftInset } from '../testing/inset';
import { openParticipants } from '../testing/open';
import { detail, person } from '../testing/portal';

// A busy machine (several agents at once) answers slowly: wait longer than the default second before giving up.
configure({ asyncUtilTimeout: 4000 });

beforeEach(() => resetNetMonitor());

const guests = [
  { id: 4, name: 'Sample Guest One', organization: 'Sample Diving Centre', contact_number: '+000 1111111' },
  { id: 5, name: 'Sample Guest Two', organization: null, contact_number: '+000 2222222' },
];

describe('the two sections', () => {
  it('lists the staff with their department and the guests with their organisation', async () => {
    await openParticipants(1, { trips: [detail({ id: 1, max_participants: 12, staff: [{ person: person(2) }, { person: person(3) }], third_party: guests })] });

    const staff = await screen.findByTestId('trip-participants-staff');
    expect(within(staff).getByText('Sample Person 2')).toBeTruthy();
    expect(within(staff).getByText('Front Office · Team member')).toBeTruthy();
    expect(within(staff).getByText('Sample Person 3')).toBeTruthy();
    expect(within(staff).getByText('Housekeeping · Team member')).toBeTruthy();

    const guestList = screen.getByTestId('trip-participants-guests');
    expect(within(guestList).getByText('Sample Guest One')).toBeTruthy();
    expect(within(guestList).getByText('Sample Diving Centre')).toBeTruthy();
    expect(within(guestList).getByText('Sample Guest Two')).toBeTruthy();
  });

  it('has a heading and a count for each section', async () => {
    await openParticipants(1, { trips: [detail({ id: 1, staff: [{ person: person(2) }], third_party: guests })] });
    await screen.findByTestId('trip-participants-staff');

    expect(within(screen.getByTestId('trip-participants-staff-section')).getByText('Staff')).toBeTruthy();
    expect(within(screen.getByTestId('trip-participants-staff-section')).getByText('1')).toBeTruthy();
    expect(within(screen.getByTestId('trip-participants-guests-section')).getByText('Guests')).toBeTruthy();
    expect(within(screen.getByTestId('trip-participants-guests-section')).getByText('2')).toBeTruthy();
  });

  it('shows the total, and the limit under the title', async () => {
    await openParticipants(1, { trips: [detail({ id: 1, max_participants: 12, staff: [{ person: person(2) }, { person: person(3) }], third_party: guests })] });
    expect(await screen.findByText('4 people on this trip')).toBeTruthy();
    expect(screen.getAllByText('4 people of 12 places').length).toBeGreaterThan(0);
  });

  it('says "1 person" for one', async () => {
    await openParticipants(1, { trips: [detail({ id: 1, staff: [{ person: person(2) }] })] });
    expect(await screen.findByText('1 person on this trip')).toBeTruthy();
    expect(totalLine(1)).toBe('1 person');
    expect(totalLine(0)).toBe('0 people');
  });

  it('shows no phone number, whatever the server sent', async () => {
    const server = createFakeServer();
    server.get('/trips/:id/participants', ok({ staff: [{ person: person(2), phone: '+000 3333333' }], third_party: guests, total: 3, max: 10 }));
    await openParticipants(1, { server, routes: false });
    await screen.findByTestId('trip-participants-staff');
    expect(screen.queryByText(/\+000/)).toBeNull();
    expect(screen.queryByText(/1111111|2222222|3333333/)).toBeNull();
  });

  it('shows the guests as rows without a staff ID', () => {
    expect(guestRows([{ id: 4, name: 'Sample Guest One', organization: 'Sample Diving Centre' }])).toEqual([
      { id: null, staff_id: '', name: 'Sample Guest One', department: 'Sample Diving Centre', position: null, avatar_url: null },
    ]);
  });

  it('reads one list from the server', async () => {
    const { server } = await openParticipants(1, { trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-participants-staff');
    expect(server.requests('GET /trips/:id/participants')).toHaveLength(1);
    expect(server.requests('GET /trips/:id/participants')[0].path).toBe('/trips/1/participants');
  });

  it('says nobody has joined yet when the trip is empty', async () => {
    await openParticipants(1, { trips: [detail({ id: 1, staff: [], third_party: [] })] });
    expect(await screen.findByTestId('trip-participants-empty')).toBeTruthy();
    expect(screen.getByText('No one has joined yet')).toBeTruthy();
  });

  it('says there are no guests for a trip with staff only', async () => {
    await openParticipants(1, { trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-participants-staff');
    expect(within(screen.getByTestId('trip-participants-guests-empty')).getByText('No guests')).toBeTruthy();
  });
});

describe('one gutter for every card', () => {
  const GUTTER = 16;

  it('puts both lists in the 16 pt gutter, not inset twice', async () => {
    await openParticipants(1, { trips: [detail({ id: 1, third_party: guests })] });
    expect(leftInset(await screen.findByTestId('trip-participants-staff'))).toBe(GUTTER);
    expect(leftInset(screen.getByTestId('trip-participants-guests'))).toBe(GUTTER);
  });

  it('puts the "No guests" card in the same gutter', async () => {
    await openParticipants(1, { trips: [detail({ id: 1 })] });
    expect(leftInset(await screen.findByTestId('trip-participants-guests-empty'))).toBe(GUTTER);
  });

  it('puts the "No one has joined yet" card, the states and the banner in the gutter', async () => {
    const { app } = await openParticipants(1, { trips: [detail({ id: 1, staff: [], third_party: [] })] });
    expect(leftInset(await screen.findByTestId('trip-participants-empty'))).toBe(GUTTER);
    await app.setOnline(false);
    expect(leftInset(await screen.findByTestId('offline-banner'))).toBe(GUTTER);
  });

  it('puts the "no access" card in the gutter', async () => {
    const server = createFakeServer();
    server.get('/trips/:id/participants', apiError('forbidden', 'No access.', 403));
    await openParticipants(1, { server, routes: false });
    expect(leftInset(await screen.findByTestId('trip-participants-forbidden'))).toBe(GUTTER);
  });

  it('puts the skeleton in the gutter', async () => {
    const server = createFakeServer();
    server.get('/trips/:id/participants', () => new Promise(() => undefined));
    await openParticipants(1, { server, routes: false });
    expect(leftInset(await screen.findByTestId('trip-participants-skeleton'))).toBe(GUTTER);
  });
});

describe('a link that is not a trip', () => {
  it('says it cannot find the trip and asks the server nothing', async () => {
    const { server } = await openParticipants('2%2F..%2Fme', { trips: [detail({ id: 2 })] });
    expect(await screen.findByTestId('trip-participants-not-found')).toBeTruthy();
    expect(server.requests('GET /trips/:id/participants')).toHaveLength(0);
  });
});

describe('the states of a screen', () => {
  it('shows skeleton rows while the people load', async () => {
    const server = createFakeServer();
    server.get('/trips/:id/participants', () => new Promise(() => undefined));
    await openParticipants(1, { server, routes: false });
    expect(await screen.findByTestId('trip-participants-skeleton')).toBeTruthy();
  });

  it('shows "We can\'t find that trip" for a 404', async () => {
    await openParticipants(99, { trips: [detail({ id: 1 })] });
    expect(await screen.findByTestId('trip-participants-not-found')).toBeTruthy();
  });

  it('shows the "no access" card for a 403', async () => {
    const server = createFakeServer();
    server.get('/trips/:id/participants', apiError('forbidden', 'No access.', 403));
    await openParticipants(1, { server, routes: false });
    expect(await screen.findByTestId('trip-participants-forbidden')).toBeTruthy();
  });

  it('shows "Try again" for any other failure, and reads the people again on the press', async () => {
    const server = createFakeServer();
    let calls = 0;
    server.get('/trips/:id/participants', () => {
      calls += 1;
      return calls === 1 ? apiError('server_error', 'Something went wrong.', 500) : ok({ staff: [{ person: person(2) }], third_party: [], total: 1, max: 5 });
    });
    await openParticipants(1, { server, routes: false });
    await fireEvent.press(await screen.findByText('Try again', {}, { timeout: 8000 }));
    expect(await screen.findByTestId('trip-participants-staff')).toBeTruthy();
  });

  it('reads the people again on pull to refresh', async () => {
    const { server, portal } = await openParticipants(1, { trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-participants-staff');
    portal.trips[0].staff.push({ person: person(9) });

    await act(async () => {
      screen.getByTestId('screen-scroll').props.refreshControl.props.onRefresh();
    });

    expect(await screen.findByText('Sample Person 9')).toBeTruthy();
    expect(server.requests('GET /trips/:id/participants').length).toBeGreaterThanOrEqual(2);
  });

  it('keeps the people it has under the offline banner', async () => {
    const { app } = await openParticipants(1, { trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-participants-staff');
    await app.setOnline(false);
    expect(await screen.findByTestId('offline-banner')).toBeTruthy();
    expect(screen.getByText('Sample Person 2')).toBeTruthy();
  });

  it('goes back to the trip', async () => {
    const { app } = await openParticipants(7, { trips: [detail({ id: 7 })] });
    await screen.findByTestId('trip-participants-staff');
    await fireEvent.press(screen.getByLabelText('Back'));
    expect((app.router?.back.mock.calls.length ?? 0) + (app.router?.replace.mock.calls.length ?? 0)).toBeGreaterThan(0);
  });
});
