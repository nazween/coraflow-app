/**
 * One trip (TRIP-02 to TRIP-04) through the harness against a stand-in portal: what the detail shows, joining (optimistic, a
 * haptic, one write through the outbox), each refusal of the server (the trip goes back and says why), leaving (after a question),
 * the folded Activity section, the states of a detail screen, and the phone without a connection.
 */
import * as Haptics from 'expo-haptics';
import { StyleSheet } from 'react-native';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, createTestQueryClient, ok } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { resetOutboxState } from '../outbox';
import { leftInset } from '../testing/inset';
import { openDetail } from '../testing/open';
import { tripDetailKey, tripListKey } from '../keys';
import { parseTrip, parseTripDetail } from '../schemas';
import { LEFT_AT, ME, MON_18, SAT_9, asTrip, detail, person, type WireDetail } from '../testing/portal';

// A busy machine (several agents at once) answers slowly: wait longer than the default second before giving up.
configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetOutboxState();
});

const joinsOf = (server: { requests: (match: string) => unknown[] }) => server.requests('POST /trips/:id/join');
const leavesOf = (server: { requests: (match: string) => unknown[] }) => server.requests('DELETE /trips/:id/join');
const toastMessage = () => toastStore.get().current?.message;

/**
 * A trip whose person (the signed-in employee, TEST0004) is already on it. The stand-in portal works out `joined` and the Join and
 * Leave rights for each person from the people on the trip.
 */
function joinedTrip(overrides: Partial<WireDetail> = {}): WireDetail {
  return detail({ id: 1, staff: [{ person: person(2) }, { person: ME }], ...overrides });
}

describe('what the detail shows', () => {
  it('shows the leaving and returning times as numerals, the days and the length', async () => {
    await openDetail(1, { trips: [detail({ id: 1 })] });
    const card = await screen.findByTestId('trip-detail-times');

    expect(within(card).getByText('Leaves')).toBeTruthy();
    expect(within(card).getByText('09:00')).toBeTruthy();
    expect(within(card).getByText('Returns')).toBeTruthy();
    expect(within(card).getByText('17:30')).toBeTruthy();
    expect(within(card).getAllByText('Sat 14 Mar')).toHaveLength(2);
    expect(within(card).getByText('8 h 30 min')).toBeTruthy();
  });

  it('reads the card as one sentence', async () => {
    await openDetail(1, { trips: [detail({ id: 1, departure_at: SAT_9, return_at: MON_18 })] });
    const card = await screen.findByTestId('trip-detail-times');
    const sentence = within(card).getByLabelText('Leaves 09:00, Sat 14 Mar. Returns 18:00, Mon 16 Mar. 2 days 9 h.');
    expect(sentence).toBeTruthy();
  });

  it('shows Maldives time for a UTC answer', async () => {
    await openDetail(1, { trips: [detail({ id: 1, departure_at: '2099-03-14T20:30:00Z', return_at: '2099-03-15T07:00:00Z' })] });
    const card = await screen.findByTestId('trip-detail-times');
    expect(within(card).getByText('01:30')).toBeTruthy();
    expect(within(card).getByText('12:00')).toBeTruthy();
    expect(within(card).getAllByText('Sun 15 Mar')).toHaveLength(2);
  });

  it('shows a dash and "Date to be confirmed" when the dates are unknown', async () => {
    await openDetail(1, { trips: [detail({ id: 1, departure_at: null, return_at: null })] });
    const card = await screen.findByTestId('trip-detail-times');
    expect(within(card).getAllByText('–').length).toBeGreaterThanOrEqual(2);
    expect(within(card).getAllByText('Date to be confirmed')).toHaveLength(2);
  });

  it('has the facts: the place, the organiser and the places', async () => {
    await openDetail(1, { trips: [detail({ id: 1, department: 'Front Office' })] });
    const facts = await screen.findByTestId('trip-detail-facts');
    expect(within(facts).getByLabelText('Location: Sample Sandbank')).toBeTruthy();
    expect(within(facts).getByLabelText('Organiser: Sample Person 1')).toBeTruthy();
    expect(within(facts).getByLabelText('For: Front Office')).toBeTruthy();
    expect(within(facts).getByLabelText('Places: 10 in total, 8 places left')).toBeTruthy();
  });

  it('leaves out a fact the server did not send', async () => {
    await openDetail(1, { trips: [detail({ id: 1, location: null, created_by: null })] });
    const facts = await screen.findByTestId('trip-detail-facts');
    expect(within(facts).queryByLabelText(/^Location/)).toBeNull();
    expect(within(facts).queryByLabelText(/^Organiser/)).toBeNull();
    expect(within(facts).getByLabelText(/^Places/)).toBeTruthy();
  });

  it('shows the places taken as words and a bar', async () => {
    await openDetail(1, { trips: [detail({ id: 1, max_participants: 20, participants_count: 12 })] });
    const seats = await screen.findByTestId('trip-detail-seats');
    expect(within(seats).getByText('12 of 20 places taken', { includeHiddenElements: true })).toBeTruthy();
    expect(within(seats).getByText('8 places left')).toBeTruthy();
    expect(within(seats).getByTestId('trip-detail-seats-bar').props.accessibilityRole).toBe('progressbar');
  });

  it('shows the first people on the trip with their department', async () => {
    await openDetail(1, { trips: [detail({ id: 1 })] });
    const people = await screen.findByTestId('trip-detail-people');
    expect(within(people).getByText('Sample Person 2')).toBeTruthy();
    expect(within(people).getByText('Front Office · Team member')).toBeTruthy();
    expect(within(people).getByText('Sample Person 3')).toBeTruthy();
  });

  it('shows guests with their organisation, and no phone number anywhere', async () => {
    await openDetail(1, {
      trips: [detail({ id: 1, third_party: [{ id: 4, name: 'Sample Guest', organization: 'Sample Diving Centre', contact_number: '+000 0000000' }] })],
    });
    const people = await screen.findByTestId('trip-detail-people');
    expect(within(people).getByText('Sample Guest')).toBeTruthy();
    expect(within(people).getByText('Sample Diving Centre')).toBeTruthy();
    expect(screen.queryByText(/000 0000000/)).toBeNull();
  });
});

describe('one gutter for every card', () => {
  const GUTTER = 16;

  it('puts the people card in the same side inset as the Join card, the times and the facts', async () => {
    await openDetail(1, { trips: [detail({ id: 1 })] });
    const people = await screen.findByTestId('trip-detail-people');
    const join = screen.getByTestId('trip-detail-join-card');
    expect(leftInset(join)).toBe(GUTTER);
    expect(leftInset(people)).toBe(leftInset(join));
  });

  it('puts the "no one has joined yet" card in the same inset', async () => {
    await openDetail(1, { trips: [detail({ id: 1, staff: [], participants_count: 0 })] });
    const empty = await screen.findByTestId('trip-detail-people-empty');
    expect(leftInset(empty)).toBe(leftInset(screen.getByTestId('trip-detail-join-card')));
  });

  it('puts the loading skeleton in the 16 pt gutter', async () => {
    const server = createFakeServer();
    server.get('/trips/:id', () => new Promise(() => undefined));
    await openDetail(1, { server, routes: false });
    expect(leftInset(await screen.findByTestId('trip-detail-skeleton'))).toBe(GUTTER);
  });

  it('puts the "no access" card and the offline banner in the 16 pt gutter', async () => {
    const server = createFakeServer();
    server.get('/trips/:id', apiError('forbidden', 'No access.', 403));
    const { app } = await openDetail(1, { server, routes: false });
    expect(leftInset(await screen.findByTestId('trip-detail-forbidden'))).toBe(GUTTER);
    await app.setOnline(false);
    expect(leftInset(await screen.findByTestId('offline-banner'))).toBe(GUTTER);
  });

  it('puts the banner over a loaded trip in the same gutter', async () => {
    const { app } = await openDetail(1, { trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-detail-join-card');
    await app.setOnline(false);
    expect(leftInset(await screen.findByTestId('offline-banner'))).toBe(GUTTER);
  });
});

describe('a trip that is over', () => {
  it('says "Finished", not "Under way", for a trip that has come back', async () => {
    await openDetail(1, { trips: [detail({ id: 1, departure_at: LEFT_AT, return_at: '2020-01-04T17:00:00+05:00', departed: true, returned: true })] });
    expect(await screen.findByTestId('trip-detail-pills-finished')).toBeTruthy();
    expect(screen.getByText('Finished')).toBeTruthy();
    expect(screen.queryByText('Under way')).toBeNull();
  });
});

describe('a link that is not a trip', () => {
  it('says "We cannot find that trip" and asks the server nothing', async () => {
    const { server } = await openDetail('1%2F..%2Fme', { trips: [detail({ id: 1 })] });
    expect(await screen.findByTestId('trip-detail-not-found')).toBeTruthy();
    expect(server.requests('GET /trips/:id')).toHaveLength(0);
  });
});

describe('the first five people and See all', () => {
  const crowd = (count: number) => Array.from({ length: count }, (_, index) => ({ person: person(index + 2) }));

  it('lists five people and offers "See all" with the total when there are more', async () => {
    const { app } = await openDetail(1, { trips: [detail({ id: 1, max_participants: 30, staff: crowd(8) })] });
    const people = await screen.findByTestId('trip-detail-people');

    expect(within(people).getAllByTestId('trip-detail-people-row')).toHaveLength(5);
    expect(within(people).getByText('Sample Person 2')).toBeTruthy();
    expect(within(people).queryByText('Sample Person 7')).toBeNull();

    const seeAll = screen.getByTestId('trip-detail-see-all');
    expect(within(seeAll).getByText('8')).toBeTruthy();
    expect(seeAll.props.accessibilityLabel).toBe('See all 8 people on this trip');
    await fireEvent.press(seeAll);
    expect(app.router?.push).toHaveBeenCalledWith('/m/trip/1/participants');
  });

  it('has no "See all" when everybody is already shown', async () => {
    await openDetail(1, { trips: [detail({ id: 1, staff: crowd(5) })] });
    await screen.findByTestId('trip-detail-people');
    expect(screen.queryByTestId('trip-detail-see-all')).toBeNull();
  });

  it('counts guests among the people', async () => {
    await openDetail(1, {
      trips: [detail({ id: 1, max_participants: 30, staff: crowd(5), third_party: [{ id: 9, name: 'Sample Guest', organization: null }] })],
    });
    await screen.findByTestId('trip-detail-people');
    expect(within(screen.getByTestId('trip-detail-see-all')).getByText('6')).toBeTruthy();
  });

  it('says nobody has joined yet', async () => {
    await openDetail(1, { trips: [detail({ id: 1, staff: [], participants_count: 0 })] });
    expect(await screen.findByText('No one has joined yet')).toBeTruthy();
  });
});

describe('joining', () => {
  it('shows "Join this trip" as the primary action: a coral fill with black ink, at least 44 points high', async () => {
    await openDetail(1, { trips: [detail({ id: 1 })] });
    const button = await screen.findByTestId('trip-join-join');

    expect(button.props.accessibilityRole).toBe('button');
    expect(button.props.accessibilityLabel).toBe('Join this trip');
    const style = StyleSheet.flatten(button.props.style);
    expect(style.backgroundColor).toBe('#F3955F');
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
    expect(StyleSheet.flatten(within(button).getByText('Join this trip').props.style).color).toBe('#000000');
  });

  it('changes the trip at once, plays the success haptic and sends one write through the outbox', async () => {
    const { server } = await openDetail(1, { trips: [detail({ id: 1, max_participants: 10 })] });
    const notify = Haptics.notificationAsync as jest.Mock;
    await fireEvent.press(await screen.findByTestId('trip-join-join'));

    // At once: Leave instead of Join, one more person, one place fewer, "Joined".
    expect(screen.queryByTestId('trip-join-join')).toBeNull();
    expect(screen.getByTestId('trip-join-leave')).toBeTruthy();
    expect(screen.getByText('3 of 10 places taken', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('7 places left')).toBeTruthy();
    expect(screen.getByTestId('trip-detail-pills-joined')).toBeTruthy();
    expect(notify).toHaveBeenCalledWith('success');

    await waitFor(() => expect(joinsOf(server)).toHaveLength(1));
    const [sent] = server.requests('POST /trips/:id/join');
    expect(sent.path).toBe('/trips/1/join');
    expect(sent.idempotencyKey).toBeTruthy();
  });

  it('puts the person among the people at once', async () => {
    const { server } = await openDetail(1, { trips: [detail({ id: 1 })] });
    await fireEvent.press(await screen.findByTestId('trip-join-join'));
    expect(within(screen.getByTestId('trip-detail-people')).getByText('Test Employee')).toBeTruthy();
    // Let the write finish, so it cannot reach the next test's server.
    await waitFor(() => expect(joinsOf(server)).toHaveLength(1));
  });

  it('ends with what the server holds, and sends one write for a double tap', async () => {
    const { server, portal } = await openDetail(1, { trips: [detail({ id: 1 })] });
    await fireEvent.press(await screen.findByTestId('trip-join-join'));
    // The second tap of a double tap lands on the button that took the first one's place: it must not open the "Leave" question.
    await fireEvent.press(screen.getByTestId('trip-join-leave'));
    expect(screen.queryByText('Leave this trip?')).toBeNull();

    await waitFor(() => expect(joinsOf(server)).toHaveLength(1));
    await waitFor(() => expect(portal.trips[0].staff.map((entry) => entry.person.staff_id)).toContain('TEST0004'));
    expect(await screen.findByText('3 of 10 places taken', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('trip-join-leave')).toBeTruthy();
    expect(toastMessage()).toBeUndefined();
  });

  it('shows no Join button when the server says the person may not join', async () => {
    await openDetail(1, { trips: [detail({ id: 1, can: { join: false, leave: false, manage: false, roll_call: false } })] });
    await screen.findByTestId('trip-detail-join-card');
    expect(screen.queryByTestId('trip-join-join')).toBeNull();
    expect(screen.queryByTestId('trip-join-leave')).toBeNull();
  });

  it.each([
    ['full', { max_participants: 3, participants_count: 3, seats_left: 0 }, 'This trip is full.'],
    ['closed', { status: 'closed' }, 'This trip is closed.'],
    ['departed', { departed: true }, 'This trip has already left.'],
  ])('rolls back when the server refuses with "%s", and says why', async (_reason, change, sentence) => {
    const { server, portal } = await openDetail(1, { trips: [detail({ id: 1, max_participants: 10 })] });
    await screen.findByTestId('trip-join-join');

    // The trip changed under the person: the screen still shows the old answer until the server refuses.
    Object.assign(portal.trips[0], change);
    const release = portal.hold();
    await fireEvent.press(screen.getByTestId('trip-join-join'));

    // Optimistic first, while the server is still thinking.
    expect(screen.getByTestId('trip-join-leave')).toBeTruthy();
    expect(screen.getByText('3 of 10 places taken', { includeHiddenElements: true })).toBeTruthy();
    await act(async () => release());

    await waitFor(() => expect(toastMessage()).toBe(sentence));
    expect(joinsOf(server)).toHaveLength(1);
    // Rolled back: not on the trip, no Leave, no "Joined", never "one more".
    await waitFor(() => expect(screen.queryByTestId('trip-join-leave')).toBeNull());
    expect(screen.queryByTestId('trip-detail-pills-joined')).toBeNull();
    expect(within(screen.getByTestId('trip-detail-people')).queryByText('Test Employee')).toBeNull();
    // The screen caught up with the server: it says why there is no Join.
    expect((await screen.findByTestId('trip-join-reason')).props.children).toBe(sentence);
    expect(screen.queryByTestId('trip-join-join')).toBeNull();
  });

  it('does not keep the refused write: nothing is left to retry', async () => {
    const { app, portal } = await openDetail(1, { trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-join-join');
    portal.trips[0].status = 'closed';
    await fireEvent.press(screen.getByTestId('trip-join-join'));
    await waitFor(() => expect(toastMessage()).toBe('This trip is closed.'));
    await waitFor(async () => expect(await app.outbox().list()).toHaveLength(0));
  });

  it('shows the server\'s own sentence when the reason is one the app has no words for', async () => {
    const server = createFakeServer();
    const trip = detail({ id: 1 });
    server.get('/trips/:id', ok(trip));
    server.get('/trips/:id/participants', ok({ staff: [], third_party: [], total: 0, max: 10 }));
    server.post('/trips/:id/join', apiError('conflict', 'Joining is paused for this trip.', 409, { reason: 'paused' }), { idempotency: 'required' });
    await openDetail(1, { server, routes: false });
    await fireEvent.press(await screen.findByTestId('trip-join-join'));
    await waitFor(() => expect(toastMessage()).toBe('Joining is paused for this trip.'));
    await waitFor(() => expect(screen.queryByTestId('trip-join-leave')).toBeNull());
  });

  it('uses the server\'s words for a 403 too', async () => {
    const server = createFakeServer();
    server.get('/trips/:id', ok(detail({ id: 1 })));
    server.get('/trips/:id/participants', ok({ staff: [], third_party: [], total: 0, max: 10 }));
    server.post('/trips/:id/join', apiError('forbidden', 'You cannot join this trip.', 403), { idempotency: 'required' });
    await openDetail(1, { server, routes: false });
    await fireEvent.press(await screen.findByTestId('trip-join-join'));
    await waitFor(() => expect(toastMessage()).toBe('You cannot join this trip.'));
  });
});

describe('what is said when a person cannot join', () => {
  it.each([
    ['is full', { max_participants: 2, participants_count: 2 }, 'This trip is full.'],
    ['is closed', { status: 'closed' }, 'This trip is closed.'],
    ['was cancelled', { status: 'cancelled' }, 'This trip was cancelled.'],
    ['has left', { departed: true }, 'This trip has already left.'],
  ])('says so for a trip that %s', async (_name, change, sentence) => {
    await openDetail(1, { trips: [detail({ id: 1, can: { join: false, leave: false, manage: false, roll_call: false }, ...change })] });
    expect((await screen.findByTestId('trip-join-reason')).props.children).toBe(sentence);
  });

  it('says nothing for a person who is on the trip: they have Leave', async () => {
    await openDetail(1, { trips: [joinedTrip()] });
    await screen.findByTestId('trip-join-leave');
    expect(screen.queryByTestId('trip-join-reason')).toBeNull();
  });
});

describe('leaving', () => {
  it('shows "Leave this trip" as the secondary action, and asks before it does anything', async () => {
    const { server } = await openDetail(1, { trips: [joinedTrip()] });
    const button = await screen.findByTestId('trip-join-leave');
    expect(button.props.accessibilityLabel).toBe('Leave this trip');
    expect(StyleSheet.flatten(button.props.style).backgroundColor).not.toBe('#F3955F');

    await fireEvent.press(button);

    expect(await screen.findByText('Leave this trip?')).toBeTruthy();
    expect(leavesOf(server)).toHaveLength(0);
    // Nothing changed behind the question.
    expect(screen.getByTestId('trip-join-leave', { includeHiddenElements: true })).toBeTruthy();
  });

  it('does nothing when the question is answered "Stay on the trip"', async () => {
    const { server } = await openDetail(1, { trips: [joinedTrip()] });
    await fireEvent.press(await screen.findByTestId('trip-join-leave'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Stay on the trip' }));

    await act(async () => undefined);
    expect(leavesOf(server)).toHaveLength(0);
    expect(screen.getByTestId('trip-join-leave')).toBeTruthy();
    expect(screen.getByTestId('trip-detail-pills-joined')).toBeTruthy();
  });

  it('leaves after a yes: the trip changes at once and one write is sent', async () => {
    const { server, portal } = await openDetail(1, { trips: [joinedTrip({ max_participants: 10 })] });
    await fireEvent.press(await screen.findByTestId('trip-join-leave'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Leave trip' }));

    // At once: Join again, one person fewer, one place back, no "Joined".
    await waitFor(() => expect(screen.getByTestId('trip-join-join')).toBeTruthy());
    expect(screen.queryByTestId('trip-detail-pills-joined')).toBeNull();
    expect(screen.getByText('1 of 10 places taken', { includeHiddenElements: true })).toBeTruthy();
    expect(within(screen.getByTestId('trip-detail-people')).queryByText('Test Employee')).toBeNull();

    await waitFor(() => expect(leavesOf(server)).toHaveLength(1));
    expect(server.requests('DELETE /trips/:id/join')[0].idempotencyKey).toBeTruthy();
    await waitFor(() => expect(portal.trips[0].staff.map((entry) => entry.person.staff_id)).not.toContain('TEST0004'));
  });

  it('treats "not on this trip" as done: nothing is put back, and the person is told', async () => {
    const { server, portal } = await openDetail(1, { trips: [joinedTrip()] });
    await screen.findByTestId('trip-join-leave');
    // Someone removed the person from the trip in the meantime.
    portal.trips[0].staff = portal.trips[0].staff.filter((entry) => entry.person.staff_id !== 'TEST0004');
    await fireEvent.press(screen.getByTestId('trip-join-leave'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Leave trip' }));

    await waitFor(() => expect(toastMessage()).toBe("You aren't on this trip."));
    expect(leavesOf(server)).toHaveLength(1);
    expect(screen.queryByTestId('trip-detail-pills-joined')).toBeNull();
  });
});

describe('a trip the list already showed', () => {
  /** The list's rows are in the cache (as after opening the list), and the detail has not answered yet. */
  function cachedList(trips: Parameters<typeof parseTrip>[0][]) {
    const client = createTestQueryClient();
    const rows = trips.map((row) => parseTrip(row)!);
    client.setQueryData(tripListKey('upcoming'), { pages: [{ data: rows, meta: { next_cursor: null } }], pageParams: [undefined] });
    return client;
  }

  function slowDetail() {
    const server = createFakeServer();
    server.get('/trips/:id', () => new Promise(() => undefined));
    server.get('/trips/:id/participants', ok({ staff: [], third_party: [], total: 0, max: 10 }));
    return server;
  }

  it('shows what the list knew at once, with skeleton rows where the people will be', async () => {
    const row = asTrip(detail({ id: 1, name: 'Sandbank picnic' }));
    await openDetail(1, { server: slowDetail(), routes: false, client: cachedList([row]) });

    expect(await screen.findByTestId('trip-detail-name')).toHaveTextContent('Sandbank picnic');
    expect(within(screen.getByTestId('trip-detail-times')).getByText('09:00')).toBeTruthy();
    expect(screen.getByTestId('trip-join-join')).toBeTruthy();
    expect(screen.getByTestId('trip-detail-people-loading')).toBeTruthy();
    expect(screen.queryByText('No one has joined yet')).toBeNull();
  });

  it('says the people load when the phone is back online, instead of a skeleton that never ends', async () => {
    const row = asTrip(detail({ id: 1 }));
    const { app } = await openDetail(1, { server: slowDetail(), routes: false, client: cachedList([row]) });
    await screen.findByTestId('trip-detail-people-loading');

    await app.setOnline(false);

    expect(await screen.findByTestId('trip-detail-people-offline')).toBeTruthy();
    expect(screen.getByText('The people load when you are back online.')).toBeTruthy();
    expect(screen.queryByTestId('trip-detail-people-loading')).toBeNull();
  });

  it('lets the person join from what the list knew, before the detail answers', async () => {
    const row = asTrip(detail({ id: 1 }));
    const server = slowDetail();
    const afterJoin = { ...row, joined: true, participants_count: 3, seats_left: 7, can: { join: false, leave: true, manage: false, roll_call: false } };
    server.post('/trips/:id/join', ok(afterJoin), { idempotency: 'required' });
    await openDetail(1, { server, routes: false, client: cachedList([row]) });

    await fireEvent.press(await screen.findByTestId('trip-join-join'));

    await waitFor(() => expect(joinsOf(server)).toHaveLength(1));
    expect(screen.getByTestId('trip-join-leave')).toBeTruthy();
  });
});

describe('the Activity section', () => {
  const trail = [
    { at: '2099-03-01T10:12:00+05:00', at_label: 'Sun 1 Mar, 10:12', text: 'Sample Person 2 joined' },
    { at: '2099-03-01T09:00:00+05:00', at_label: 'Sun 1 Mar, 09:00', text: 'Sample Person 1 created the trip' },
  ];

  it('is there for an answer that has an activity trail, and folded', async () => {
    await openDetail(1, { trips: [detail({ id: 1, activity: trail })], session: 'admin' });
    const toggle = await screen.findByTestId('trip-detail-activity-toggle');

    expect(toggle.props.accessibilityLabel).toBe('Activity');
    expect(toggle.props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.queryByText('Sample Person 2 joined')).toBeNull();
  });

  it('lists the entries, newest first as sent, once it is opened, and folds again', async () => {
    await openDetail(1, { trips: [detail({ id: 1, activity: trail })], session: 'admin' });
    await fireEvent.press(await screen.findByTestId('trip-detail-activity-toggle'));

    const list = await screen.findByTestId('trip-detail-activity-list');
    const lines = within(list).getAllByText(/joined|created the trip/).map((node) => node.props.children);
    expect(lines).toEqual(['Sample Person 2 joined', 'Sample Person 1 created the trip']);
    expect(within(list).getByText('Sun 1 Mar, 10:12')).toBeTruthy();
    expect(screen.getByTestId('trip-detail-activity-toggle').props.accessibilityState).toMatchObject({ expanded: true });

    await fireEvent.press(screen.getByTestId('trip-detail-activity-toggle'));
    expect(screen.queryByTestId('trip-detail-activity-list')).toBeNull();
  });

  it('says so when the trail is empty', async () => {
    await openDetail(1, { trips: [detail({ id: 1, activity: [] })], session: 'admin' });
    await fireEvent.press(await screen.findByTestId('trip-detail-activity-toggle'));
    expect(await screen.findByTestId('trip-detail-activity-empty')).toBeTruthy();
  });

  it('is not there when the answer has no activity (everybody who is not an Admin)', async () => {
    await openDetail(1, { trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-detail-join-card');
    expect(screen.queryByTestId('trip-detail-activity')).toBeNull();
    expect(screen.queryByText('Activity')).toBeNull();
  });
});

describe('the states of a detail screen', () => {
  it('shows skeleton rows while the trip loads', async () => {
    const server = createFakeServer();
    server.get('/trips/:id', () => new Promise(() => undefined));
    await openDetail(1, { server, routes: false });
    expect(await screen.findByTestId('trip-detail-skeleton')).toBeTruthy();
  });

  it('shows "We can\'t find that trip" for a 404', async () => {
    await openDetail(99, { trips: [detail({ id: 1 })] });
    expect(await screen.findByTestId('trip-detail-not-found')).toBeTruthy();
    expect(screen.getByText("We can't find that trip")).toBeTruthy();
  });

  it('shows the "no access" card for a 403', async () => {
    const server = createFakeServer();
    server.get('/trips/:id', apiError('forbidden', 'No access.', 403));
    await openDetail(1, { server, routes: false });
    expect(await screen.findByTestId('trip-detail-forbidden')).toBeTruthy();
  });

  it('shows "Try again" for any other failure, and reads the trip again on the press', async () => {
    const server = createFakeServer();
    let calls = 0;
    server.get('/trips/:id', () => {
      calls += 1;
      return calls === 1 ? apiError('server_error', 'Something went wrong.', 500) : ok(detail({ id: 1 }));
    });
    server.get('/trips/:id/participants', ok({ staff: [], third_party: [], total: 0, max: 10 }));
    await openDetail(1, { server, routes: false });
    await fireEvent.press(await screen.findByText('Try again', {}, { timeout: 8000 }));
    expect(await screen.findByTestId('trip-detail-join-card')).toBeTruthy();
  });

  it('reads the trip again on pull to refresh', async () => {
    const { server } = await openDetail(1, { trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-detail-join-card');
    const before = server.requests('GET /trips/:id').length;
    await act(async () => {
      screen.getByTestId('screen-scroll').props.refreshControl.props.onRefresh();
    });
    await waitFor(() => expect(server.requests('GET /trips/:id').length).toBeGreaterThan(before));
  });

  it('goes back to the list of trips', async () => {
    const { app } = await openDetail(1, { trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-detail-join-card');
    await fireEvent.press(screen.getByLabelText('Back'));
    expect((app.router?.back.mock.calls.length ?? 0) + (app.router?.replace.mock.calls.length ?? 0)).toBeGreaterThan(0);
  });
});

describe('without a connection', () => {
  it('reads a trip that was opened before from the saved copy, under the banner', async () => {
    const { app } = await openDetail(1, { trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-detail-join-card');
    await app.setOnline(false);
    expect(await screen.findByTestId('offline-banner')).toBeTruthy();
    expect(screen.getByText('Sandbank picnic')).toBeTruthy();
    expect(screen.getByTestId('trip-join-join')).toBeTruthy();
  });

  it('reads a trip that was opened before on a cold start without a connection, people included', async () => {
    const client = createTestQueryClient();
    client.setQueryData(tripDetailKey(1), { data: parseTripDetail(detail({ id: 1 })), meta: {} });
    const server = createFakeServer();
    server.get('/trips/:id', () => new Promise(() => undefined));

    const { app } = await openDetail(1, { server, routes: false, client });
    await app.setOnline(false);

    expect(await screen.findByTestId('trip-detail-join-card')).toBeTruthy();
    expect(screen.getByText('Sample Person 2')).toBeTruthy();
    expect(screen.queryByTestId('trip-detail-people-offline')).toBeNull();
    expect(screen.getByTestId('offline-banner')).toBeTruthy();
  });

  it('queues a join, shows it as waiting to send, and sends it once the phone is back online', async () => {
    const { app, server, portal } = await openDetail(1, { trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-join-join');
    await app.setOnline(false);

    await fireEvent.press(screen.getByTestId('trip-join-join'));

    expect(screen.getByTestId('trip-join-leave')).toBeTruthy();
    expect(await screen.findByTestId('trip-detail-pills-pending')).toBeTruthy();
    expect(screen.getByText('Waiting to send')).toBeTruthy();
    expect(joinsOf(server)).toHaveLength(0);
    expect(await app.outbox().list({ module: 'trip' })).toHaveLength(1);

    await app.setOnline(true);

    await waitFor(() => expect(joinsOf(server)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('trip-detail-pills-pending')).toBeNull());
    expect(portal.trips[0].staff.map((entry) => entry.person.staff_id)).toContain('TEST0004');
    expect(screen.getByTestId('trip-detail-pills-joined')).toBeTruthy();
  });

  it('queues a leave the same way', async () => {
    const { app, server } = await openDetail(1, { trips: [joinedTrip()] });
    await screen.findByTestId('trip-join-leave');
    await app.setOnline(false);

    await fireEvent.press(screen.getByTestId('trip-join-leave'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Leave trip' }));

    expect(await screen.findByTestId('trip-detail-pills-pending')).toBeTruthy();
    expect(leavesOf(server)).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(leavesOf(server)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('trip-detail-pills-pending')).toBeNull());
  });

  it('rolls a queued join back when the server refuses it later', async () => {
    const { app, portal } = await openDetail(1, { trips: [detail({ id: 1 })] });
    await screen.findByTestId('trip-join-join');
    await app.setOnline(false);
    await fireEvent.press(screen.getByTestId('trip-join-join'));
    expect(screen.getByTestId('trip-join-leave')).toBeTruthy();

    portal.trips[0].max_participants = 2;
    portal.trips[0].seats_left = 0;
    await app.setOnline(true);

    await waitFor(() => expect(toastMessage()).toBe('This trip is full.'));
    await waitFor(() => expect(screen.queryByTestId('trip-join-leave')).toBeNull());
    expect(screen.queryByTestId('trip-detail-pills-pending')).toBeNull();
  });
});
