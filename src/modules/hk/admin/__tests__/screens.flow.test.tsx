/**
 * /m/hk/admin/rooms (acceptance 2), /m/hk/admin/reports and /m/hk/admin/minibar-reports (acceptance 6), and the forbidden state of every
 * admin screen without hk.admin (acceptance 7).
 */
import React from 'react';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';

import { todayYmd } from '@/features/datetime';
import { resetNetMonitor } from '@/lib/net';
import { apiError, validationFailed } from '@/testing';

import { AttendantsScreen } from '../screens/AttendantsScreen';
import { DashboardScreen } from '../screens/DashboardScreen';
import { LogStatusScreen } from '../screens/LogStatusScreen';
import { ReportsScreen } from '../screens/ReportsScreen';
import { RoomsScreen } from '../screens/RoomsScreen';
import { VisitEditorScreen } from '../screens/VisitEditorScreen';
import { COMMAND_URL, DAY, housekeepingReportJson, minibarReportJson, roomsBoardJson, type Raw } from '../testing/fixtures';
import { openAdmin, quietNativeBits } from '../testing/open';

configure({ asyncUtilTimeout: 6000 });

const ROOMS = 'GET /housekeeping/admin/rooms';
const ATTENDANT_CAPS = ['hk.access', 'hk.menu', 'hk.attendant', 'hk.room_service'];

/** The room numbers on the board, in its order. */
function roomsShown(): string[] {
  return screen.getAllByTestId(/^hk-admin-room-card-(\d+)$/).map((card) => (card.props.testID as string).replace('hk-admin-room-card-', ''));
}

beforeEach(() => {
  resetNetMonitor();
  quietNativeBits();
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('<RoomsScreen />', () => {
  it('shows every room of the service day with its status, census, both services, notes and Minibar', async () => {
    const { server } = await openAdmin(<RoomsScreen />);
    expect(server.requests(ROOMS)[0].query).toEqual({});
    const head = await screen.findByTestId('hk-admin-room-card-101-head');
    expect(within(head).getByText('101')).toBeTruthy();
    expect(within(head).getByText('Occupied')).toBeTruthy();
    expect(within(head).getByText('2 Adults / 1 Child')).toBeTruthy();
    expect(within(head).getByText('Morning')).toBeTruthy();
    expect(within(head).getByText('Done')).toBeTruthy();
    expect(within(head).getByText('Evening')).toBeTruthy();
    expect(within(head).getByText('In progress')).toBeTruthy();
    // The app writes its own word for the server's "Minibar refilled".
    expect(within(head).getByText('Refilled')).toBeTruthy();
    expect(within(head).getByText('2 notes')).toBeTruthy();
    expect(roomsShown()).toEqual(['101', '102', '103', '104']);
    const arrival = screen.getByTestId('hk-admin-room-card-102-head');
    expect(within(arrival).getByText('Arrival · arrives 14:20')).toBeTruthy();
    expect(within(screen.getByTestId('hk-admin-room-card-104-head')).queryByText('1 note')).toBeNull();
    expect(within(screen.getByTestId('hk-admin-room-card-103-head')).getByText('Vacant')).toBeTruthy();
  });

  it('opens a room to its services, notes and Minibar, and a visit opens its editor', async () => {
    const { app } = await openAdmin(<RoomsScreen />);
    await screen.findByTestId('hk-admin-room-card-101-head');
    expect(screen.queryByTestId('hk-admin-room-card-101-body')).toBeNull();

    await fireEvent.press(screen.getByTestId('hk-admin-room-card-101-head'));
    const body = await screen.findByTestId('hk-admin-room-card-101-body');
    expect(within(body).getByText('Late checkout approved.')).toBeTruthy();
    expect(within(body).getByText('Soda x3')).toBeTruthy();
    expect(within(body).getByText('Second refill open')).toBeTruthy();
    expect(within(body).getByText('Extra towels by the pool.')).toBeTruthy();

    // One card is open at a time.
    await fireEvent.press(screen.getByTestId('hk-admin-room-card-102-head'));
    await screen.findByTestId('hk-admin-room-card-102-body');
    await waitFor(() => expect(screen.queryByTestId('hk-admin-room-card-101-body')).toBeNull());
    expect(within(screen.getByTestId('hk-admin-room-card-102-body')).getByText('Earlier comment')).toBeTruthy();
    expect(within(screen.getByTestId('hk-admin-room-card-102-body')).getByText('Needs extra pillows.')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('hk-admin-room-card-102-morning'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/hk/admin/visit/503');
  });

  it("says what a service handed over in the server's words, so a counter keeps the label of its catalogue", async () => {
    const board = roomsBoardJson();
    // A counter whose label is not its key with spaces: the catalogue is the admin's to edit.
    const room: Raw = board.rooms[0];
    const visits = room.visits as Raw;
    board.rooms[0] = { ...room, visits: { ...visits, morning: { ...(visits.morning as Raw), counters: { bath_towel: 2, bath_rug_night: 1 }, handed_over: 'Bath towel x2, Bath rug (night) x1, Beddings changed' } } };
    await openAdmin(<RoomsScreen />, { customize: (server) => server.get('/housekeeping/admin/rooms', board) });

    await screen.findByTestId('hk-admin-room-card-101-head');
    await fireEvent.press(screen.getByTestId('hk-admin-room-card-101-head'));
    const body = await screen.findByTestId('hk-admin-room-card-101-body');
    expect(within(body).getByText('Handed over: Bath towel x2, Bath rug (night) x1, Beddings changed')).toBeTruthy();
    // Not a name made from the key.
    expect(within(body).queryByText(/Bath rug night/)).toBeNull();
    // A service with nothing handed over has no such line, as on the website.
    expect(within(screen.getByTestId('hk-admin-room-card-101-evening-facts')).queryByText(/Handed over/)).toBeNull();
  });

  it('filters by status over the chips, and counts the rooms of each status', async () => {
    await openAdmin(<RoomsScreen />);
    await screen.findByTestId('hk-admin-room-card-101-head');
    expect(screen.getByRole('radio', { name: 'All, 4' })).toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'Done, 2' }));
    expect(roomsShown()).toEqual(['101', '102']);
    await fireEvent.press(screen.getByRole('radio', { name: 'Not serviced, 2' }));
    expect(roomsShown()).toEqual(['102', '104']);
    await fireEvent.press(screen.getByRole('radio', { name: 'To do, 2' }));
    expect(roomsShown()).toEqual(['103', '104']);
    await fireEvent.press(screen.getByRole('radio', { name: 'All, 4' }));
    expect(roomsShown()).toEqual(['101', '102', '103', '104']);
  });

  it('filters by attendant: who is allocated the room or logged either of its services', async () => {
    await openAdmin(<RoomsScreen />);
    await screen.findByTestId('hk-admin-room-card-101-head');
    await fireEvent.press(screen.getByTestId('hk-admin-rooms-attendant'));
    // Only the people the board names are offered.
    expect(await screen.findByTestId('hk-admin-rooms-attendant-picker-row-TEST0022')).toBeTruthy();
    expect(screen.getByTestId('hk-admin-rooms-attendant-picker-row-TEST0021')).toBeTruthy();
    expect(screen.queryByTestId('hk-admin-rooms-attendant-picker-row-TEST0011')).toBeNull();

    await fireEvent.press(screen.getByTestId('hk-admin-rooms-attendant-picker-row-TEST0022'));
    await waitFor(() => expect(screen.queryByTestId('hk-admin-rooms-attendant-picker')).toBeNull());
    expect(roomsShown()).toEqual(['102', '104']);
    expect(within(screen.getByTestId('hk-admin-rooms-attendant')).getByText('Test Attendant Two')).toBeTruthy();
  });

  it('combines the two filters, says when nothing matches, and clears them', async () => {
    await openAdmin(<RoomsScreen />);
    await screen.findByTestId('hk-admin-room-card-101-head');
    await fireEvent.press(screen.getByTestId('hk-admin-rooms-attendant'));
    await fireEvent.press(await screen.findByTestId('hk-admin-rooms-attendant-picker-row-TEST0022'));
    await waitFor(() => expect(screen.queryByTestId('hk-admin-rooms-attendant-picker')).toBeNull());
    // The counts follow the attendant: of this one's two rooms none is in progress.
    await fireEvent.press(screen.getByRole('radio', { name: 'In progress, 0' }));

    expect(await screen.findByTestId('hk-admin-rooms-empty')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(roomsShown()).toEqual(['101', '102', '103', '104']));
    expect(screen.getByRole('radio', { name: 'All, 4' })).toBeChecked();
    expect(within(screen.getByTestId('hk-admin-rooms-attendant')).getByText('Everyone')).toBeTruthy();
  });

  it('opens with the status of its link', async () => {
    await openAdmin(<RoomsScreen status="in_progress" />);
    await screen.findByTestId('hk-admin-room-card-101-head');
    expect(screen.getByRole('radio', { name: 'In progress, 2' })).toBeChecked();
    expect(roomsShown()).toEqual(['101', '103']);
  });

  it('says when the TV board could not be read, and keeps the visits', async () => {
    await openAdmin(<RoomsScreen />, { customize: (server) => server.get('/housekeeping/admin/rooms', { ...roomsBoardJson(), allocation_error: true }) });
    const banner = await screen.findByTestId('hk-admin-allocation-error');
    expect(within(banner).getByText(/Room allocations could not be loaded/)).toBeTruthy();
    expect(roomsShown()).toEqual(['101', '102', '103', '104']);
  });

  it('says when the board has no rooms', async () => {
    await openAdmin(<RoomsScreen />, { customize: (server) => server.get('/housekeeping/admin/rooms', { ...roomsBoardJson(), rooms: [] }) });
    expect(await screen.findByText('No rooms on the board yet')).toBeTruthy();
  });

  it('shows the forbidden state without hk.admin', async () => {
    const { server } = await openAdmin(<RoomsScreen />, { caps: ATTENDANT_CAPS, settle: false });
    expect(screen.getByTestId('hk-admin-forbidden')).toBeTruthy();
    expect(server.requests(/housekeeping/)).toHaveLength(0);
  });
});

describe('<ReportsScreen />', () => {
  it('shows the notice that the reports moved, and opens Housekeeping Command in the browser', async () => {
    const open = jest.spyOn(WebBrowser, 'openBrowserAsync').mockResolvedValue({ type: 'opened' } as never);
    const { server } = await openAdmin(<ReportsScreen />);
    expect(server.requests('GET /housekeeping/admin/reports')[0].query).toEqual({});
    expect(await screen.findByText('Reports are now in Housekeeping Command')).toBeTruthy();
    expect(screen.getByText(/Housekeeping Command opens on the resort network only, with its own sign-in/)).toBeTruthy();

    await fireEvent.press(screen.getByTestId('hk-admin-reports-open'));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(COMMAND_URL);
  });

  it('shows the read-only summary under the notice', async () => {
    await openAdmin(<ReportsScreen />);
    const summary = await screen.findByTestId('hk-admin-report-summary');
    expect(within(summary).getByText('By day')).toBeTruthy();
    expect(within(summary).getByText('By attendant')).toBeTruthy();
    expect(within(summary).getByText('Test Attendant One')).toBeTruthy();
    expect(within(summary).getByText('Towels and items')).toBeTruthy();
    expect(within(summary).getByText('Bath towel')).toBeTruthy();
    // There is no export here: the CSV is Housekeeping Command's.
    expect(screen.queryByRole('button', { name: /export|download|share/i })).toBeNull();
  });

  it('shows only the notice when the answer has no report key', async () => {
    await openAdmin(<ReportsScreen />, { customize: (server) => server.get('/housekeeping/admin/reports', { moved: true, command_url: COMMAND_URL }) });
    expect(await screen.findByText('Reports are now in Housekeeping Command')).toBeTruthy();
    expect(await screen.findByTestId('hk-admin-reports-open')).toBeTruthy();
    expect(screen.queryByTestId('hk-admin-report-summary')).toBeNull();
    expect(screen.queryByTestId('hk-admin-report-from-box')).toBeNull();
  });

  it('never offers a button for an address that is not a web page', async () => {
    await openAdmin(<ReportsScreen />, { customize: (server) => server.get('/housekeeping/admin/reports', housekeepingReportJson({ command_url: 'javascript:alert(1)' })) });
    expect(await screen.findByText('Reports are now in Housekeeping Command')).toBeTruthy();
    expect(screen.queryByTestId('hk-admin-reports-open')).toBeNull();
  });

  it('offers no button while the address is missing, and says so', async () => {
    await openAdmin(<ReportsScreen kind="minibar" />, { customize: (server) => server.get('/housekeeping/admin/minibar/reports', minibarReportJson({ command_url: null })) });
    expect(await screen.findByText(/has no address yet/)).toBeTruthy();
    expect(screen.queryByTestId('hk-admin-reports-open')).toBeNull();
  });

  it('asks for a range only when both ends are days', async () => {
    const { server } = await openAdmin(<ReportsScreen />);
    await screen.findByTestId('hk-admin-report-summary');
    const reads = () => server.requests('GET /housekeeping/admin/reports').length;
    const before = reads();
    // Both of the calendar's picks are today (Maldives time), so the test holds on any day it runs.
    const today = todayYmd();

    await fireEvent.press(screen.getByTestId('hk-admin-report-to-box'));
    await fireEvent.press(await screen.findByTestId(`month-grid-day-${today}`));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('date-field-sheet')).toBeNull());
    await fireEvent.press(screen.getByRole('button', { name: 'Show' }));
    expect(await screen.findByText('Pick both dates.')).toBeTruthy();
    expect(reads()).toBe(before);

    await fireEvent.press(screen.getByTestId('hk-admin-report-from-box'));
    await fireEvent.press(await screen.findByTestId(`month-grid-day-${today}`));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('date-field-sheet')).toBeNull());
    await fireEvent.press(screen.getByRole('button', { name: 'Show' }));
    await waitFor(() => expect(server.requests('GET /housekeeping/admin/reports').at(-1)?.query).toEqual({ from: today, to: today }));
    expect(screen.queryByText('Pick both dates.')).toBeNull();
    expect(await screen.findByTestId('hk-admin-report-reset')).toBeTruthy();
  });

  it('shows the Minibar report, narrowed to one room', async () => {
    const { server } = await openAdmin(<ReportsScreen kind="minibar" />);
    expect(await screen.findByText('Minibar report')).toBeTruthy();
    expect(server.requests('GET /housekeeping/admin/minibar/reports')[0].query).toEqual({});
    const summary = await screen.findByTestId('hk-admin-report-summary');
    expect(within(summary).getByText('By room')).toBeTruthy();
    // "Second refills" is both a count and the list of them.
    expect(within(summary).getAllByText('Second refills')).toHaveLength(2);
    // Each refill says what went out, by the label the server sends for the item.
    expect(within(summary).getByText('Chips x1 · Test Attendant One · at 21:10')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Room'), '101');
    await fireEvent.press(screen.getByRole('button', { name: 'Show' }));
    await waitFor(() => expect(server.requests('GET /housekeeping/admin/minibar/reports').at(-1)?.query).toEqual({ room: '101' }));
  });

  it('links each report screen to the other one', async () => {
    const { app } = await openAdmin(<ReportsScreen />);
    await screen.findByTestId('hk-admin-report-summary');
    await fireEvent.press(screen.getByRole('button', { name: /Minibar reports/ }));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/hk/admin/minibar-reports');
  });

  it('links the Minibar reports back to the housekeeping reports', async () => {
    const { app } = await openAdmin(<ReportsScreen kind="minibar" />);
    await screen.findByTestId('hk-admin-report-summary');
    await fireEvent.press(screen.getByTestId('hk-admin-reports-other'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/hk/admin/reports');
  });

  it('keeps the notice and the form when a new range fails, and says so under the form with Try again', async () => {
    const READ = 'GET /housekeeping/admin/minibar/reports';
    const { server } = await openAdmin(<ReportsScreen kind="minibar" />);
    await screen.findByTestId('hk-admin-report-summary');
    server.failNext(apiError('server_error', 'Something went wrong on our side.', 500), { match: READ });

    await fireEvent.changeText(screen.getByLabelText('Room'), '101');
    await fireEvent.press(screen.getByRole('button', { name: 'Show' }));
    const failed = await screen.findByTestId('hk-admin-report-range-failed');
    // The notice, the way to Housekeeping Command and the form are still there.
    expect(screen.getByTestId('hk-admin-reports-notice')).toBeTruthy();
    expect(screen.getByTestId('hk-admin-reports-open')).toBeTruthy();
    expect(screen.getByLabelText('Room')).toHaveProp('value', '101');
    expect(screen.getByRole('button', { name: 'Show' })).toBeTruthy();
    expect(screen.queryByTestId('hk-admin-reports-error')).toBeNull();

    await fireEvent.press(within(failed).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('hk-admin-report-summary')).toBeTruthy();
    expect(screen.queryByTestId('hk-admin-report-range-failed')).toBeNull();
    expect(server.requests(READ).at(-1)?.query).toEqual({ room: '101' });
  });

  it('puts the sentence of a 422 on the room under the room', async () => {
    const { server } = await openAdmin(<ReportsScreen kind="minibar" />);
    await screen.findByTestId('hk-admin-report-summary');
    server.failNext(validationFailed({ room: ['The room may be at most 20 characters.'] }), { match: 'GET /housekeeping/admin/minibar/reports' });
    await fireEvent.changeText(screen.getByLabelText('Room'), 'B-101');
    await fireEvent.press(screen.getByRole('button', { name: 'Show' }));
    expect(await screen.findByText('The room may be at most 20 characters.')).toBeTruthy();
    expect(screen.queryByTestId('hk-admin-report-range-failed')).toBeNull();
    expect(screen.getByTestId('hk-admin-reports-notice')).toBeTruthy();
  });

  it('shows the forbidden state without hk.admin', async () => {
    const { server } = await openAdmin(<ReportsScreen kind="minibar" />, { caps: ATTENDANT_CAPS, settle: false });
    expect(screen.getByTestId('hk-admin-forbidden')).toBeTruthy();
    expect(server.requests(/housekeeping/)).toHaveLength(0);
  });
});

describe('the forbidden state without hk.admin (acceptance 7)', () => {
  /** Every admin screen, made afresh for each test. */
  const screens: readonly [string, () => React.ReactElement][] = [
    ['dashboard', () => <DashboardScreen />],
    ['rooms', () => <RoomsScreen />],
    ['attendants', () => <AttendantsScreen />],
    ['visit editor', () => <VisitEditorScreen id={501} />],
    ['log status', () => <LogStatusScreen date={DAY} slot="morning" />],
    ['reports', () => <ReportsScreen />],
    ['minibar reports', () => <ReportsScreen kind="minibar" />],
  ];

  it.each(screens)('the %s asks the portal for nothing and shows the way out', async (_name, makeScreen) => {
    const { app, server } = await openAdmin(makeScreen(), { caps: ATTENDANT_CAPS, settle: false });
    const state = screen.getByTestId('hk-admin-forbidden');
    expect(within(state).getByText("You don't have access")).toBeTruthy();
    await fireEvent.press(within(state).getByRole('button', { name: 'Go back' }));
    // Back where the person came from, or to Home when there is nothing under the screen.
    expect((app.router?.back.mock.calls.length ?? 0) + (app.router?.replace.mock.calls.length ?? 0)).toBe(1);
    expect(server.requests(/housekeeping/)).toHaveLength(0);
  });
});
