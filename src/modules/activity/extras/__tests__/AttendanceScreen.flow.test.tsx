import { AccessibilityInfo } from 'react-native';
import { QueryClient } from '@tanstack/react-query';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, forbidden, notFound, renderWithApp, type FakeServer } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { activityDetailKey } from '../../keys';
import manifest from '../../module';
import { resetOutboxState } from '../../outbox';
import { resetSlots } from '../../slots';
import { pinToday, unpinToday } from '../../testing/clock';
import { installActivityRoutes, timed } from '../../testing/fixtures';
import { ATTENDEE_SEARCH_DEBOUNCE_MS } from '../components/AttendeeSearchSheet';
import { resetAttendanceState } from '../outbox';
import { AttendanceScreen, NO_ONE_YET } from '../screens/AttendanceScreen';
import { MANAGE_CAPS, READ_CAPS, installAttendanceRoutes, mark, type AttendanceRoomOptions } from '../testing/fixtures';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  // While the search sheet is open the screen behind it is hidden from a screen reader (and so from the queries by default); the
  // tests read the list behind the sheet too, so hidden elements count. (The library puts its defaults back after each test.)
  configure({ defaultIncludeHiddenElements: true });
  pinToday();
  resetNetMonitor();
  resetOutboxState();
  resetAttendanceState();
  resetSlots();
  resetToasts();
  // A test renderer has no native views: give any ref'd view a handle, as the sheet's own tests do.
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  unpinToday();
});

const manifests = [manifest];
const POST = 'POST /activities/:id/participants';
const DELETE = 'DELETE /activities/:id/participants/:participantId';
const SEARCH = 'GET /activities/attendee-search';
const rowsOnScreen = () => screen.queryAllByTestId(/^activity-attendance-row-\d+$/).map((node) => node.props.testID as string);

/** An activity that started this morning and tracks attendance (id 101), and the attendance routes of it. */
function world(options: AttendanceRoomOptions = {}, { manage = true }: { manage?: boolean } = {}) {
  const server = createFakeServer();
  // The first route that matches answers, so the fixed path `attendee-search` goes in before `/activities/:id`.
  const room = installAttendanceRoutes(server, { manage, ...options });
  installActivityRoutes(server, [timed(1, '2026-11-22', '08:00', '12:00', { track_attendance: true })], { manage });
  return { server, room };
}

async function open(server: FakeServer, options: { caps?: string[]; session?: 'hod' | 'employee'; id?: string } = {}) {
  return renderWithApp(<AttendanceScreen id={options.id ?? '101'} />, {
    session: options.session ?? 'hod',
    caps: options.caps ?? MANAGE_CAPS,
    server,
    manifests,
  });
}

async function openSearch() {
  await fireEvent.press(await screen.findByRole('button', { name: 'Mark someone present' }));
  return screen.findByTestId('attendee-search-results');
}

const tapPerson = (employeeId: number) => fireEvent.press(screen.getByTestId(`attendee-search-row-${employeeId}`));

describe('the list', () => {
  it('shows who was marked, newest first, with the time of each mark and the count', async () => {
    const { server } = world({ participants: [mark(1, '09:00'), mark(2, '10:30'), mark(3, '09:45')] });
    await open(server);
    expect(await screen.findByTestId('activity-attendance-count')).toHaveTextContent('3 present');
    expect(rowsOnScreen()).toEqual(['activity-attendance-row-202', 'activity-attendance-row-203', 'activity-attendance-row-201']);
    expect(screen.getByRole('text', { name: 'Test Employee 02, marked at 10:30' })).toBeTruthy();
    expect(within(screen.getByTestId('activity-attendance-row-203')).getByText('Marked at 09:45')).toBeTruthy();
    // The activity is named under the title.
    expect(await screen.findByText(/Test Activity 01, Sun 22 Nov 2026, 08:00 to 12:00/)).toBeTruthy();
  });

  it('says "1 present" for one person', async () => {
    const { server } = world({ participants: [mark(1)] });
    await open(server);
    expect(await screen.findByTestId('activity-attendance-count')).toHaveTextContent('1 present');
  });

  it('says that no one is marked yet, and where to start for a manager', async () => {
    const { server } = world();
    await open(server);
    expect(await screen.findByTestId('activity-attendance-empty')).toBeTruthy();
    expect(screen.getByText(NO_ONE_YET)).toBeTruthy();
    expect(screen.getByText('Choose "Mark someone present" to add the first person.')).toBeTruthy();
  });

  it('keeps the list readable offline, under the offline banner', async () => {
    const { server } = world({ participants: [mark(1)] });
    const app = await open(server);
    await screen.findByTestId('activity-attendance-row-201');
    await app.setOnline(false);
    expect(await screen.findByTestId('activity-attendance-offline')).toBeTruthy();
    expect(screen.getByTestId('activity-attendance-row-201')).toBeTruthy();
  });

  it('shows the "no access" card when the server refuses the list, and "not found" when the activity is gone', async () => {
    const { server } = world();
    server.failNext(forbidden("You don't have access to this."), { match: 'GET /activities/:id/participants' });
    await open(server);
    expect(await screen.findByTestId('activity-attendance-forbidden')).toBeTruthy();
  });

  it("says the activity can't be found when the server says it is gone", async () => {
    const { server } = world();
    server.failNext(notFound(), { match: 'GET /activities/:id/participants' });
    await open(server);
    expect(await screen.findByTestId('activity-attendance-not-found')).toBeTruthy();
  });

  it('says it can\'t find an activity that does not exist, without asking the server for an id that is not a number', async () => {
    const { server } = world();
    await open(server, { id: '../etc' });
    expect(await screen.findByTestId('activity-attendance-not-found')).toBeTruthy();
    expect(server.requests('GET /activities/:id/participants')).toHaveLength(0);
  });
});

describe('who may mark and remove', () => {
  it('gives a manager "Mark someone present" and a Remove button on each row', async () => {
    const { server } = world({ participants: [mark(1), mark(2)] });
    await open(server);
    expect(await screen.findByRole('button', { name: 'Mark someone present' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Test Employee 01' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Test Employee 02' })).toBeTruthy();
  });

  it('gives an employee the list and nothing to change it with', async () => {
    const { server } = world({ participants: [mark(1)] }, { manage: false });
    await open(server, { caps: READ_CAPS, session: 'employee' });
    expect(await screen.findByTestId('activity-attendance-row-201')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark someone present' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    expect(server.requests(SEARCH)).toHaveLength(0);
  });

  it('hides them when the record says the person may not mark, even with the capability', async () => {
    const { server } = world({ participants: [mark(1)] }, { manage: false });
    await open(server, { caps: MANAGE_CAPS });
    await screen.findByTestId('activity-attendance-row-201');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Mark someone present' })).toBeNull());
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
  });

  it('shows the "no access" card to a person without activity.access, and asks for nothing', async () => {
    const { server } = world();
    await open(server, { caps: [], session: 'employee' });
    expect(await screen.findByTestId('activity-attendance-forbidden')).toBeTruthy();
    expect(server.requests('GET /activities/:id/participants')).toHaveLength(0);
  });
});

describe('the search sheet', () => {
  it('opens with the first 20 employees by name and e-mail, before anything is typed', async () => {
    const { server } = world();
    await open(server);
    await openSearch();
    expect(screen.getAllByTestId(/^attendee-search-row-\d+$/)).toHaveLength(20);
    expect(screen.getByText('Test Employee 01')).toBeTruthy();
    expect(screen.getByText('employee01@example.test')).toBeTruthy();
    expect(screen.getByText('Showing the first 20. Type more to narrow it down.')).toBeTruthy();
    expect(server.requests(SEARCH)[0].query.q).toBeUndefined();
  });

  it('waits 300 ms after the last key and searches once for what was typed', async () => {
    const { server } = world();
    await open(server);
    await openSearch();
    expect(ATTENDEE_SEARCH_DEBOUNCE_MS).toBe(300);
    const before = server.requests(SEARCH).length;

    const field = screen.getByTestId('attendee-search-search');
    await fireEvent.changeText(field, 'T');
    await fireEvent.changeText(field, 'Te');
    await fireEvent.changeText(field, 'Employee 07');
    // Nothing has been asked yet: the person is still typing.
    expect(server.requests(SEARCH).length).toBe(before);

    await waitFor(() => expect(server.requests(SEARCH).length).toBe(before + 1), { timeout: 3000 });
    expect(server.requests(SEARCH)[before].query.q).toBe('Employee 07');
    await waitFor(() => expect(screen.getAllByTestId(/^attendee-search-row-\d+$/)).toHaveLength(1));
    expect(screen.getByTestId('attendee-search-row-207')).toBeTruthy();
  });

  it('says so when no one is found', async () => {
    const { server } = world();
    await open(server);
    await openSearch();
    await fireEvent.changeText(screen.getByTestId('attendee-search-search'), 'nobody at all');
    expect(await screen.findByTestId('attendee-search-empty', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText('No one found')).toBeTruthy();
  });

  it('marks the person on a tap, and stays open for the next one', async () => {
    const { server, room } = world();
    await open(server);
    await openSearch();

    await tapPerson(201);
    expect(await screen.findByTestId('activity-attendance-row-201')).toBeTruthy();
    await waitFor(() => expect(server.applied(POST)).toHaveLength(1));
    // The sheet is still there, with the person shown as present, and the next person can be tapped.
    expect(screen.getByTestId('attendee-search-results')).toBeTruthy();
    expect(within(screen.getByTestId('attendee-search-row-201')).getByText('Present')).toBeTruthy();
    await tapPerson(202);
    await waitFor(() => expect(server.applied(POST)).toHaveLength(2));

    expect(room.participants.map((row) => row.employee.id).sort()).toEqual([201, 202]);
    const sent = server.requests(POST);
    expect(sent[0].path).toBe('/activities/101/participants');
    expect(sent[0].body).toEqual({ employee_id: 201 });
    expect(sent[0].idempotencyKey).toBeTruthy();
    expect(sent[0].idempotencyKey).not.toBe(sent[1].idempotencyKey);
    await waitFor(() => expect(screen.getByTestId('activity-attendance-count')).toHaveTextContent('2 present'));
  });

  it('does not offer a person who is on the list already for a second mark', async () => {
    const { server } = world({ participants: [mark(1)] });
    await open(server);
    await screen.findByTestId('activity-attendance-row-201');
    await openSearch();
    const row = screen.getByTestId('attendee-search-row-201');
    expect(within(row).getByText('Present')).toBeTruthy();
    await fireEvent.press(row);
    expect(server.requests(POST)).toHaveLength(0);
  });
});

describe('marking with a weak signal (ACT-11)', () => {
  it('shows the person at once with a "Sending" mark while offline, and sends the mark once when the signal is back', async () => {
    const { server, room } = world();
    const app = await open(server);
    await openSearch();
    await app.setOnline(false);

    await tapPerson(201);
    expect(await screen.findByTestId('activity-attendance-row-201')).toBeTruthy();
    expect(screen.getByTestId('activity-attendance-sending-201')).toHaveTextContent('Sending');
    expect(screen.getByRole('text', { name: /^Test Employee 01, marked at \d\d:\d\d, sending, will be sent when you are online$/ })).toBeTruthy();
    expect(server.requests(POST)).toHaveLength(0);

    // The same person again, while the first mark waits: still one row.
    await tapPerson(201);
    expect(rowsOnScreen()).toEqual(['activity-attendance-row-201']);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(POST)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('activity-attendance-sending-201')).toBeNull());
    expect(server.requests(POST)).toHaveLength(1);
    expect(room.participants).toHaveLength(1);
    expect(rowsOnScreen()).toEqual(['activity-attendance-row-201']);
    expect(screen.getByTestId('activity-attendance-count')).toHaveTextContent('1 present');
  });

  it('sends several marks made offline in the order they were made, each once', async () => {
    const { server, room } = world();
    const app = await open(server);
    await openSearch();
    await app.setOnline(false);
    await tapPerson(203);
    await tapPerson(201);
    await tapPerson(202);
    expect(rowsOnScreen()).toHaveLength(3);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(POST)).toHaveLength(3), { timeout: 6000 });
    expect(server.requests(POST).map((request) => (request.body as { employee_id: number }).employee_id)).toEqual([203, 201, 202]);
    expect(room.participants).toHaveLength(3);
    await waitFor(() => expect(screen.queryAllByTestId(/^activity-attendance-sending-\d+$/)).toHaveLength(0));
    expect(rowsOnScreen()).toHaveLength(3);
  });

  it('does not make a second request for a person tapped twice', async () => {
    const { server } = world();
    await open(server);
    await openSearch();
    await tapPerson(201);
    await tapPerson(201);
    await waitFor(() => expect(server.applied(POST)).toHaveLength(1));
    expect(server.requests(POST)).toHaveLength(1);
    expect(rowsOnScreen()).toEqual(['activity-attendance-row-201']);
  });

  it('shows the person once when the server says they were marked already (a repeat answers the same row)', async () => {
    const { server, room } = world();
    await open(server);
    await screen.findByTestId('activity-attendance-empty');
    await openSearch();
    // Another phone marked the person while this one had not read the list yet.
    room.participants.push(mark(1, '09:15'));
    await tapPerson(201);
    await waitFor(() => expect(server.applied(POST)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('activity-attendance-sending-201')).toBeNull());
    expect(rowsOnScreen()).toEqual(['activity-attendance-row-201']);
    expect(room.participants).toHaveLength(1);
  });
});

describe('when the server refuses a mark', () => {
  /** Taps the person with the phone offline, so the row is seen (waiting), then gives the signal back so the server answers. */
  async function tapOffline(app: Awaited<ReturnType<typeof open>>, employeeId: number) {
    await app.setOnline(false);
    await tapPerson(employeeId);
    expect(await screen.findByTestId(`activity-attendance-sending-${employeeId}`)).toBeTruthy();
    await app.setOnline(true);
  }

  it('says "You can mark people once the activity has started." on a 409 not_started, and takes the person off the list', async () => {
    const { server } = world({ started: false });
    const app = await open(server);
    await openSearch();
    await tapOffline(app, 201);
    await waitFor(() => expect(toastStore.get().current?.message).toBe('You can mark people once the activity has started.'));
    await waitFor(() => expect(screen.queryByTestId('activity-attendance-row-201')).toBeNull());
    expect(server.requests(POST)).toHaveLength(1);
    // The search sheet stays open and the person can be marked again once the activity has started.
    expect(screen.getByTestId('attendee-search-results')).toBeTruthy();
    expect(within(screen.getByTestId('attendee-search-row-201')).queryByText('Present')).toBeNull();
    // The refused entry is not kept: nothing is sent again.
    await app.flush();
    expect(server.requests(POST)).toHaveLength(1);
  });

  it('says "Attendance is not tracked for this activity." on a 409 attendance_off, takes the person off and closes the screen', async () => {
    const { server, room } = world();
    const app = await open(server);
    await screen.findByTestId('activity-attendance-empty');
    await openSearch();
    room.tracks = false;
    await tapOffline(app, 201);

    await waitFor(() => expect(toastStore.get().current?.message).toBe('Attendance is not tracked for this activity.'));
    await waitFor(() => expect(screen.queryByTestId('activity-attendance-row-201')).toBeNull());
    const router = app.router;
    await waitFor(() => expect((router?.back as jest.Mock).mock.calls.length + (router?.replace as jest.Mock).mock.calls.length).toBeGreaterThan(0));
  });

  it('closes the screen with the same sentence when the list itself says the activity does not track attendance', async () => {
    const { server } = world({ tracks: false });
    // Spied on before the render: the list's 409 can land while the screen is still opening.
    const invalidate = jest.spyOn(QueryClient.prototype, 'invalidateQueries');
    const app = await open(server);
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Attendance is not tracked for this activity.'));
    const router = app.router;
    await waitFor(() => expect((router?.back as jest.Mock).mock.calls.length + (router?.replace as jest.Mock).mock.calls.length).toBeGreaterThan(0));
    // The activity under the screen is read again, so its "Attendance" row goes.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [...activityDetailKey(101)], exact: true });
  });

  it("shows the server's own sentence for any other refusal, and takes the person off the list", async () => {
    const { server } = world();
    server.failNext(forbidden('You may not mark people here.'), { match: POST });
    const app = await open(server);
    await openSearch();
    await tapOffline(app, 201);
    await waitFor(() => expect(toastStore.get().current?.message).toBe('You may not mark people here.'));
    await waitFor(() => expect(screen.queryByTestId('activity-attendance-row-201')).toBeNull());
  });
});

describe('removing a mark', () => {
  it('asks first, and sends one removal with a key when the person confirms', async () => {
    const { server, room } = world({ participants: [mark(1), mark(2)] });
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove Test Employee 01' }));
    expect(await screen.findByText('Remove this mark?')).toBeTruthy();
    expect(screen.getByText('Test Employee 01 will no longer show as present.')).toBeTruthy();
    expect(server.requests(DELETE)).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: /^Remove$/ }));
    // The row goes at once.
    await waitFor(() => expect(screen.queryByTestId('activity-attendance-row-201')).toBeNull());
    await waitFor(() => expect(server.applied(DELETE)).toHaveLength(1));
    expect(server.requests(DELETE)[0].path).toBe('/activities/101/participants/301');
    expect(server.requests(DELETE)[0].idempotencyKey).toBeTruthy();
    expect(room.participants.map((row) => row.employee.id)).toEqual([202]);
    expect(screen.getByTestId('activity-attendance-count')).toHaveTextContent('1 present');
  });

  it('does not remove when the person cancels', async () => {
    const { server, room } = world({ participants: [mark(1)] });
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove Test Employee 01' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Remove this mark?')).toBeNull());
    expect(server.requests(DELETE)).toHaveLength(0);
    expect(room.participants).toHaveLength(1);
    expect(screen.getByTestId('activity-attendance-row-201')).toBeTruthy();
  });

  it('brings the mark back, with the server\'s sentence, when the server refuses the removal', async () => {
    const { server } = world({ participants: [mark(1)] });
    server.failNext(forbidden('You may not remove marks.'), { match: DELETE });
    await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove Test Employee 01' }));
    await fireEvent.press(await screen.findByRole('button', { name: /^Remove$/ }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('You may not remove marks.'));
    await waitFor(() => expect(screen.getByTestId('activity-attendance-row-201')).toBeTruthy());
  });

  it('takes back a mark that is still waiting to be sent, so the server never hears of it', async () => {
    const { server, room } = world();
    const app = await open(server);
    await openSearch();
    await app.setOnline(false);
    await tapPerson(201);
    await screen.findByTestId('activity-attendance-sending-201');

    await fireEvent.press(screen.getByRole('button', { name: 'Remove Test Employee 01' }));
    await fireEvent.press(await screen.findByRole('button', { name: /^Remove$/ }));
    await waitFor(() => expect(screen.queryByTestId('activity-attendance-row-201')).toBeNull());

    await app.setOnline(true);
    await app.flush();
    expect(server.requests(POST)).toHaveLength(0);
    expect(room.participants).toHaveLength(0);
  });
});
