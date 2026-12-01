import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, renderWithApp, type FakeServer } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import * as calendarApi from '../api';
import manifest from '../module';
import { resetOutboxState } from '../outbox';
import { CalendarScreen } from '../screens/CalendarScreen';
import { pinToday, unpinToday } from '../testing/clock';
import { MANAGE_CAPS, READ_CAPS, entry, installCalendarRoutes } from '../testing/fixtures';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  pinToday();
  resetNetMonitor();
  resetOutboxState();
  resetToasts();
  // A test renderer has no native views, so findNodeHandle finds nothing: give any view a handle, as the sheet tests do. The sheet
  // uses it to give screen reader focus back to the row that opened it.
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
});
afterEach(() => {
  jest.restoreAllMocks();
  unpinToday();
});

const manifests = [manifest];
const rangeRequests = (server: FakeServer) => server.requests('GET /calendar').filter((request) => request.query.from !== undefined);

async function open(server: FakeServer, options: { caps?: string[]; session?: 'hrHod' | 'employee' } = {}) {
  return renderWithApp(<CalendarScreen />, {
    session: options.session ?? 'hrHod',
    caps: options.caps ?? MANAGE_CAPS,
    server,
    manifests,
  });
}

const day = (ymd: string) => screen.getByTestId(`month-grid-day-${ymd}`);

/** The colours of the dots under a day, in order. */
function dotColors(ymd: string): string[] {
  return screen.getByTestId(`month-grid-dots-${ymd}`).children.map((child) => {
    const style = StyleSheet.flatten((child as unknown as { props: { style: StyleProp<ViewStyle> } }).props.style);
    return String(style?.backgroundColor);
  });
}

describe('the month and its dots', () => {
  it('asks for the days of the visible grid and draws a dot in the colour of each entry of a day, up to three', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [
      entry(1, '2026-11-10', '09:00', '10:00', { color: '#3788d8' }),
      entry(2, '2026-11-10', '11:00', '12:00', { color: '#d1403f' }),
      entry(3, '2026-11-10', '13:00', '14:00', { color: '#2f8f4e' }),
      entry(4, '2026-11-10', '15:00', '16:00', { color: '#8754c4' }),
      entry(5, '2026-11-12'),
      entry(6, '2026-10-30'),
      entry(7, '2026-12-03'),
      entry(8, '2027-02-01'),
    ]);
    await open(server);

    await waitFor(() => expect(screen.getByTestId('month-grid-dots-2026-11-10')).toBeTruthy());
    // The range is the 42 days the grid shows, Monday 26 October to Sunday 6 December.
    expect(rangeRequests(server)).toHaveLength(1);
    expect(rangeRequests(server)[0].query).toEqual({ from: '2026-10-26', to: '2026-12-06' });

    // Four entries on the 10th: three dots, each in its entry's colour, but a screen reader hears all four.
    expect(dotColors('2026-11-10')).toEqual(['#3788d8', '#d1403f', '#2f8f4e']);
    expect(day('2026-11-10').props.accessibilityLabel).toBe('Tuesday, 10 November 2026, 4 items');
    expect(screen.getByTestId('month-grid-dots-2026-11-12').children).toHaveLength(1);
    expect(day('2026-11-12').props.accessibilityLabel).toBe('Thursday, 12 November 2026, 1 item');
    // The days of the neighbouring months that the grid shows have their dots; days outside the grid and quiet days have none.
    expect(screen.getByTestId('month-grid-dots-2026-10-30')).toBeTruthy();
    expect(screen.getByTestId('month-grid-dots-2026-12-03')).toBeTruthy();
    expect(screen.queryByTestId('month-grid-dots-2026-11-11')).toBeNull();
  });

  it('marks every day of a multi-day entry, and lists it under each of those days', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-18', '09:00', '17:00', { title: 'Test Conference', color: '#8754c4' }, '2026-11-20')]);
    await open(server);
    await waitFor(() => expect(screen.getByTestId('month-grid-dots-2026-11-18')).toBeTruthy());
    for (const ymd of ['2026-11-18', '2026-11-19', '2026-11-20']) {
      expect(screen.getByTestId(`month-grid-dots-${ymd}`)).toBeTruthy();
      expect(dotColors(ymd)).toEqual(['#8754c4']);
    }
    expect(screen.queryByTestId('month-grid-dots-2026-11-17')).toBeNull();
    expect(screen.queryByTestId('month-grid-dots-2026-11-21')).toBeNull();

    // The first day says when it starts, the middle one says all day, the last one says when it ends.
    await fireEvent.press(day('2026-11-18'));
    expect(await screen.findByText('From 09:00 · Test Hall')).toBeTruthy();
    await fireEvent.press(day('2026-11-19'));
    expect(await screen.findByText('All day · Test Hall')).toBeTruthy();
    await fireEvent.press(day('2026-11-20'));
    expect(await screen.findByText('Until 17:00 · Test Hall')).toBeTruthy();
    expect(screen.getByText('Test Conference')).toBeTruthy();
  });

  it("shows today's entries under the grid at first, and the chosen day's when a day is pressed", async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [
      entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night' }),
      entry(2, '2026-11-22', '08:00', '09:30', { title: 'Test Briefing' }),
      entry(3, '2026-11-12', '09:00', '10:00', { title: 'Test Quiz Night' }),
    ]);
    await open(server);

    // Today is chosen: its header says so, and the entries are in time order.
    expect(await screen.findByText('Test Yoga Night')).toBeTruthy();
    expect(screen.getByTestId('agenda-header-2026-11-22')).toBeTruthy();
    expect(screen.getByText('Today, Sun 22 Nov')).toBeTruthy();
    expect(screen.getAllByTestId(/^calendar-row-\d+$/).map((row) => row.props.testID)).toEqual(['calendar-row-102', 'calendar-row-101']);
    expect(screen.queryByText('Test Quiz Night')).toBeNull();

    await fireEvent.press(day('2026-11-12'));
    expect(await screen.findByText('Test Quiz Night')).toBeTruthy();
    expect(screen.queryByText('Test Yoga Night')).toBeNull();
    expect(screen.getByText('Thu 12 Nov')).toBeTruthy();
  });

  it('shows each row as a colour bar, the title, the time range and the place', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-22', '09:00', '10:30', { title: 'Test Meeting', color: '#d9622b', location: 'Test Boardroom' })]);
    await open(server);
    const row = await screen.findByTestId('calendar-row-101');
    expect(within(row).getByText('Test Meeting')).toBeTruthy();
    expect(within(row).getByText('09:00 to 10:30 · Test Boardroom')).toBeTruthy();
    // The bar is hidden from a screen reader (the row's own label names the colour), so the test asks for it explicitly.
    const bar = screen.getByTestId('calendar-row-101-bar', { hidden: true });
    expect(StyleSheet.flatten(bar.props.style).backgroundColor).toBe('#d9622b');
    // The row says what it is and its colour by name, so the bar is not the only carrier of it.
    expect(row.props.accessibilityLabel).toBe('Test Meeting, 09:00 to 10:30, Test Boardroom, Orange colour');
  });

  it('says so when nothing is planned on the chosen day', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-12')]);
    await open(server);
    await screen.findByTestId('month-grid-dots-2026-11-12');
    await fireEvent.press(day('2026-11-14'));
    expect(screen.getByText('Nothing is planned on this day.')).toBeTruthy();
    expect(screen.queryAllByTestId(/^calendar-row-\d+$/)).toHaveLength(0);
  });

  it('reads each month once and keeps it: going to the next month and back asks for the next month only', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-12'), entry(2, '2026-12-14')]);
    await open(server);
    await screen.findByTestId('month-grid-dots-2026-11-12');

    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    expect(await screen.findByTestId('month-grid-dots-2026-12-14')).toBeTruthy();
    // 1 December 2026 is a Tuesday: the grid is Monday 30 November to Sunday 10 January.
    expect(rangeRequests(server)).toHaveLength(2);
    expect(rangeRequests(server)[1].query).toEqual({ from: '2026-11-30', to: '2027-01-10' });

    await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByTestId('month-grid-dots-2026-11-12')).toBeTruthy();
    expect(rangeRequests(server)).toHaveLength(2);
  });

  it('jumps back to today with the Today button', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night' })]);
    await open(server);
    await screen.findByText('Test Yoga Night');
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('header', { name: 'January 2027' })).toBeTruthy();
    expect(screen.queryByText('Test Yoga Night')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeTruthy();
    expect(await screen.findByText('Test Yoga Night')).toBeTruthy();
    expect(screen.getByText('Today, Sun 22 Nov')).toBeTruthy();
  });
});

describe('the entry sheet', () => {
  it('opens when an entry is pressed and shows its title, when, place and description', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [
      entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night', description: 'Bring a mat and a towel.', location: 'Test Beach Deck' }),
    ]);
    await open(server);
    await fireEvent.press(await screen.findByTestId('calendar-row-101'));

    const sheet = await screen.findByTestId('calendar-sheet');
    expect(within(sheet).getByText('Test Beach Deck')).toBeTruthy();
    expect(within(sheet).getByText('Bring a mat and a towel.')).toBeTruthy();
    // The title and when it is stand in the sheet's header; the list behind the sheet is hidden from a screen reader.
    const header = screen.getByTestId('sheet-header');
    expect(within(header).getByText('Test Yoga Night')).toBeTruthy();
    expect(within(header).getByText('Sun 22 Nov 2026, 16:00 to 17:00')).toBeTruthy();
  });

  it('shows who added the entry when the answer says so', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-22', '16:00', '17:00', { created_by_name: 'Test Manager' })]);
    await open(server);
    await fireEvent.press(await screen.findByTestId('calendar-row-101'));
    const sheet = await screen.findByTestId('calendar-sheet');
    expect(within(sheet).getByText('Added by')).toBeTruthy();
    expect(within(sheet).getByText('Test Manager')).toBeTruthy();
  });

  it('does not show who added it to a person who may not manage, because the answer does not say', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-22')], { manage: false });
    await open(server, { caps: READ_CAPS, session: 'employee' });
    await fireEvent.press(await screen.findByTestId('calendar-row-101'));
    const sheet = await screen.findByTestId('calendar-sheet');
    expect(within(sheet).queryByText('Added by')).toBeNull();
    expect(within(sheet).getByText('Test description.')).toBeTruthy();
  });
});

describe('who may do what', () => {
  it('gives a member of Human Resources an Add button on the chosen day, and Edit and Delete in the sheet', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-25')]);
    const app = await open(server, { session: 'hrHod', caps: MANAGE_CAPS });
    await screen.findByTestId('month-grid-dots-2026-11-25');

    await fireEvent.press(screen.getByRole('button', { name: 'Add' }));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/calendar/new?date=2026-11-22');
    await fireEvent.press(day('2026-11-25'));
    await fireEvent.press(screen.getByRole('button', { name: 'Add' }));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/calendar/new?date=2026-11-25');

    await fireEvent.press(await screen.findByTestId('calendar-row-101'));
    const sheet = await screen.findByTestId('calendar-sheet');
    expect(within(sheet).getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'Delete' })).toBeTruthy();
    await fireEvent.press(within(sheet).getByRole('button', { name: 'Edit' }));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/calendar/101/edit');
  });

  it('gives an Employee no Add button and no Edit or Delete, but the same calendar to read', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night' })], { manage: false });
    await open(server, { caps: READ_CAPS, session: 'employee' });
    expect(await screen.findByText('Test Yoga Night')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();

    await fireEvent.press(screen.getByTestId('calendar-row-101'));
    await screen.findByTestId('calendar-sheet');
    expect(screen.queryByTestId('calendar-sheet-manage')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('hides Edit and Delete when the record says the person may not manage it, even with the capability', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-22')], { manage: false });
    await open(server, { caps: MANAGE_CAPS });
    await fireEvent.press(await screen.findByTestId('calendar-row-101'));
    await screen.findByTestId('calendar-sheet');
    expect(screen.queryByTestId('calendar-sheet-manage')).toBeNull();
  });

  it('shows the "no access" card to a person without calendar.access, and asks for nothing', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, []);
    await open(server, { caps: [], session: 'employee' });
    expect(await screen.findByTestId('calendar-forbidden')).toBeTruthy();
    expect(server.requests('GET /calendar')).toHaveLength(0);
  });
});

describe('deleting from the sheet', () => {
  it('asks first, then takes the entry off the calendar and sends one delete with a key', async () => {
    const server = createFakeServer();
    const state = installCalendarRoutes(server, [entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night' })]);
    await open(server);
    await fireEvent.press(await screen.findByTestId('calendar-row-101'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete this entry?')).toBeTruthy();
    expect(server.requests('DELETE /calendar/:id')).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Delete entry' }));
    await waitFor(() => expect(server.applied('DELETE /calendar/:id')).toHaveLength(1));
    expect(server.requests('DELETE /calendar/:id')[0].path).toBe('/calendar/101');
    expect(server.requests('DELETE /calendar/:id')[0].idempotencyKey).toBeTruthy();
    expect(state.entries).toHaveLength(0);
    await waitFor(() => expect(screen.queryByText('Test Yoga Night')).toBeNull());
    expect(screen.queryByTestId('month-grid-dots-2026-11-22')).toBeNull();
    expect(screen.queryByTestId('calendar-sheet')).toBeNull();
  });

  it('sends nothing when the person cancels', async () => {
    const server = createFakeServer();
    const state = installCalendarRoutes(server, [entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night' })]);
    await open(server);
    await fireEvent.press(await screen.findByTestId('calendar-row-101'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Delete this entry?')).toBeNull());
    expect(server.requests('DELETE /calendar/:id')).toHaveLength(0);
    expect(state.entries).toHaveLength(1);
    expect(screen.getByTestId('calendar-sheet')).toBeTruthy();
  });

  it('brings the entry back, and says why, when the server refuses the delete', async () => {
    const server = createFakeServer();
    const state = installCalendarRoutes(server, [entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night' })]);
    server.failNext(forbidden("You don't have access to this."), { match: 'DELETE /calendar/:id' });
    await open(server);
    await fireEvent.press(await screen.findByTestId('calendar-row-101'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete entry' }));
    expect(await screen.findByText("You don't have access to this.")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('calendar-row-101')).toBeTruthy());
    expect(screen.getByTestId('month-grid-dots-2026-11-22')).toBeTruthy();
    expect(state.entries).toHaveLength(1);
  });
  it('says nothing was deleted, and keeps the entry, when the phone cannot save the delete', async () => {
    const server = createFakeServer();
    const state = installCalendarRoutes(server, [entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night' })]);
    jest.spyOn(calendarApi, 'enqueue').mockRejectedValueOnce(new Error('The outbox is not ready.'));
    await open(server);
    await fireEvent.press(await screen.findByTestId('calendar-row-101'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete entry' }));
    expect(await screen.findByText("We couldn't save that on this phone. Try again.")).toBeTruthy();
    expect(screen.queryByText('Entry deleted')).toBeNull();
    expect(screen.getByTestId('calendar-row-101')).toBeTruthy();
    expect(server.requests('DELETE /calendar/:id')).toHaveLength(0);
    expect(state.entries).toHaveLength(1);
  });
});

describe('when something is wrong', () => {
  it('shows an error with "Try again" when the month cannot be read and nothing is cached', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night' })]);
    server.failNext(apiError('bad_request', 'Something went wrong on our side.', 400), { match: 'GET /calendar', times: 1 });
    await open(server);
    expect(await screen.findByTestId('calendar-day-error')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Test Yoga Night')).toBeTruthy();
  });
});
