import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createQueryClient } from '@/lib/query';
import { apiError, createFakeServer, forbidden, renderWithApp, type FakeServer } from '@/testing';

import { todayKey } from '../keys';
import manifest from '../module';
import { resetOutboxState } from '../outbox';
import { ActivitiesScreen } from '../screens/ActivitiesScreen';
import { resetSlots } from '../slots';
import { pinToday, unpinToday } from '../testing/clock';
import { MANAGE_CAPS, READ_CAPS, allDay, installActivityRoutes, timed } from '../testing/fixtures';

beforeEach(() => {
  pinToday();
  resetNetMonitor();
  resetOutboxState();
  resetSlots();
});
afterEach(unpinToday);

const manifests = [manifest];
const rangeRequests = (server: FakeServer) => server.requests('GET /activities').filter((request) => request.query.from !== undefined);

interface OpenOptions {
  caps?: string[];
  session?: 'hod' | 'employee';
  tab?: string;
  client?: ReturnType<typeof createQueryClient>;
}

async function open(server: FakeServer, options: OpenOptions = {}) {
  return renderWithApp(<ActivitiesScreen tab={options.tab} />, {
    session: options.session ?? 'hod',
    caps: options.caps ?? MANAGE_CAPS,
    server,
    manifests,
    client: options.client,
  });
}

const day = (ymd: string) => screen.getByTestId(`month-grid-day-${ymd}`);

describe('the calendar tab', () => {
  it('asks for the days of the visible grid and draws a dot for each activity of a day, up to three', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [
      timed(1, '2026-11-10', '09:00', '10:00'),
      timed(2, '2026-11-10', '11:00', '12:00'),
      timed(3, '2026-11-10', '13:00', null),
      timed(4, '2026-11-10', '15:00', '16:00'),
      timed(5, '2026-11-12'),
      timed(6, '2026-10-30'),
      timed(7, '2026-12-03'),
      timed(8, '2027-02-01'),
    ]);
    await open(server);

    await waitFor(() => expect(screen.getByTestId('month-grid-dots-2026-11-10')).toBeTruthy());
    // The range is the 42 days the grid shows, Monday 26 October to Sunday 6 December.
    expect(rangeRequests(server)).toHaveLength(1);
    expect(rangeRequests(server)[0].query).toEqual({ from: '2026-10-26', to: '2026-12-06' });

    // Four activities on the 10th: three dots, but a screen reader hears all four.
    expect(screen.getByTestId('month-grid-dots-2026-11-10').children).toHaveLength(3);
    expect(day('2026-11-10').props.accessibilityLabel).toBe('Tuesday, 10 November 2026, 4 items');
    expect(screen.getByTestId('month-grid-dots-2026-11-12').children).toHaveLength(1);
    expect(day('2026-11-12').props.accessibilityLabel).toBe('Thursday, 12 November 2026, 1 item');
    // The days of the neighbouring months that the grid shows have their dots; days outside the grid and quiet days have none.
    expect(screen.getByTestId('month-grid-dots-2026-10-30')).toBeTruthy();
    expect(screen.getByTestId('month-grid-dots-2026-12-03')).toBeTruthy();
    expect(screen.queryByTestId('month-grid-dots-2026-11-11')).toBeNull();
  });

  it('marks every day of a multi-day activity', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [allDay(1, '2026-11-18', '2026-11-20')]);
    await open(server);
    await waitFor(() => expect(screen.getByTestId('month-grid-dots-2026-11-18')).toBeTruthy());
    for (const ymd of ['2026-11-18', '2026-11-19', '2026-11-20']) expect(screen.getByTestId(`month-grid-dots-${ymd}`)).toBeTruthy();
    expect(screen.queryByTestId('month-grid-dots-2026-11-17')).toBeNull();
    expect(screen.queryByTestId('month-grid-dots-2026-11-21')).toBeNull();
  });

  it("shows today's activities under the grid at first, and the chosen day's when a day is pressed", async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [
      timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' }),
      allDay(2, '2026-11-22', '2026-11-22', { title: 'Test Clean-up Day' }),
      timed(3, '2026-11-12', '09:00', '10:00', { title: 'Test Quiz Night' }),
    ]);
    await open(server);

    // Today is chosen: its header says so, all-day activities come first, then the rest by time.
    expect(await screen.findByText('Test Yoga')).toBeTruthy();
    expect(screen.getByTestId('agenda-header-2026-11-22')).toBeTruthy();
    expect(screen.getByText('Today, Sun 22 Nov')).toBeTruthy();
    const order = screen.getAllByTestId(/^activity-row-\d+$/).map((row) => row.props.testID);
    expect(order).toEqual(['activity-row-102', 'activity-row-101']);
    expect(screen.queryByText('Test Quiz Night')).toBeNull();

    await fireEvent.press(day('2026-11-12'));
    expect(await screen.findByText('Test Quiz Night')).toBeTruthy();
    expect(screen.queryByText('Test Yoga')).toBeNull();
    expect(screen.getByText('Thu 12 Nov')).toBeTruthy();
    // The row says when and where.
    expect(screen.getByText('09:00 to 10:00 · Test Hall')).toBeTruthy();
  });

  it('says so when nothing is planned on the chosen day', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-12')]);
    await open(server);
    await screen.findByTestId('month-grid-dots-2026-11-12');
    await fireEvent.press(day('2026-11-14'));
    expect(screen.getByText('Nothing is planned on this day.')).toBeTruthy();
    expect(screen.queryAllByTestId(/^activity-row-\d+$/)).toHaveLength(0);
  });

  it('opens an activity when its row is pressed', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00')]);
    const app = await open(server);
    await fireEvent.press(await screen.findByTestId('activity-row-101'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/activity/101');
  });

  it('reads each month once and keeps it: going to the next month and back asks for the next month only', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-12'), timed(2, '2026-12-14')]);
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

  it('keeps the chosen day when the new grid still shows it, and otherwise goes to the first of the month', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-12-01', '09:00', '10:00', { title: 'Test December Start' })]);
    await open(server);
    await screen.findByText('Today, Sun 22 Nov');
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    // The grid of December starts on Monday 30 November, so 22 November is not in it: the first of December is chosen.
    expect(await screen.findByText('Tue 1 Dec')).toBeTruthy();
    expect(await screen.findByText('Test December Start')).toBeTruthy();
  });

  it('jumps back to today with the Today button', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    await open(server);
    await screen.findByText('Test Yoga');
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('header', { name: 'January 2027' })).toBeTruthy();
    expect(screen.queryByText('Test Yoga')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeTruthy();
    expect(await screen.findByText('Test Yoga')).toBeTruthy();
    expect(screen.getByText('Today, Sun 22 Nov')).toBeTruthy();
  });
});

describe('adding an activity', () => {
  it('has an Add button for a manager that opens the form on the chosen day', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, []);
    const app = await open(server);
    await screen.findByText('Nothing is planned on this day.');

    await fireEvent.press(screen.getByRole('button', { name: 'Add' }));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/activity/new?date=2026-11-22');

    await fireEvent.press(day('2026-11-25'));
    await fireEvent.press(screen.getByRole('button', { name: 'Add' }));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/activity/new?date=2026-11-25');
  });

  it('has no Add button for a person who may not manage', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22')], { manage: false });
    await open(server, { caps: READ_CAPS, session: 'employee' });
    await screen.findByTestId('activity-row-101');
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
  });
});

describe('the list tab', () => {
  const upcoming = () => [
    timed(1, '2026-11-24', '09:00', '10:00', { title: 'Test Later' }),
    timed(2, '2026-11-23', '09:00', '10:00', { title: 'Test Sooner' }),
    timed(3, '2026-11-10', '09:00', '10:00', { title: 'Test Over' }),
    timed(4, '2026-11-22', '08:00', '09:00', { title: 'Test Earlier Today' }),
  ];

  it('lists what is coming up, soonest first, each with its day', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, upcoming());
    await open(server, { tab: 'list' });
    expect(await screen.findByText('Test Sooner')).toBeTruthy();
    const titles = screen.getAllByTestId(/^activity-row-\d+$/).map((row) => row.props.accessibilityLabel);
    expect(titles[0]).toContain('Test Earlier Today');
    expect(titles[1]).toContain('Test Sooner');
    expect(titles[2]).toContain('Test Later');
    expect(screen.queryByText('Test Over')).toBeNull();
    expect(screen.getByText('Mon 23 Nov · 09:00 to 10:00 · Test Hall')).toBeTruthy();
    expect(server.requests('GET /activities').at(-1)?.query).toMatchObject({ scope: 'upcoming' });
  });

  it('shows the past ones, latest first, when the Past switch is on', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [...upcoming(), timed(5, '2026-11-02', '09:00', '10:00', { title: 'Test Older' })]);
    await open(server, { tab: 'list' });
    await screen.findByText('Test Sooner');

    await fireEvent.press(screen.getByRole('switch', { name: 'Past activities' }));
    expect(await screen.findByText('Test Over')).toBeTruthy();
    expect(screen.queryByText('Test Sooner')).toBeNull();
    const titles = screen.getAllByTestId(/^activity-row-\d+$/).map((row) => row.props.accessibilityLabel);
    expect(titles[0]).toContain('Test Over');
    expect(titles[1]).toContain('Test Older');
    expect(server.requests('GET /activities').at(-1)?.query).toMatchObject({ scope: 'past' });
  });

  it('says so when nothing is coming up', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, []);
    await open(server, { tab: 'list' });
    expect(await screen.findByText('Nothing is coming up')).toBeTruthy();
  });

  it('opens on the list for ?tab=list and on today for ?tab=today, and switches with the segmented control', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, upcoming());
    await open(server, { tab: 'list' });
    await screen.findByText('Test Sooner');
    expect(screen.getByRole('radio', { name: 'List', checked: true })).toBeTruthy();

    await fireEvent.press(screen.getByRole('radio', { name: 'Calendar' }));
    expect(await screen.findByRole('header', { name: 'November 2026' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Today' }));
    expect(await screen.findByTestId('activity-today-list')).toBeTruthy();
  });
});

describe('the today tab', () => {
  it('lists what is on today, all-day activities first and the rest by time', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [
      timed(1, '2026-11-22', '15:00', '16:00', { title: 'Test Afternoon' }),
      timed(2, '2026-11-22', '08:00', '09:00', { title: 'Test Morning' }),
      allDay(3, '2026-11-22', '2026-11-22', { title: 'Test All Day' }),
      timed(4, '2026-11-23', '09:00', '10:00', { title: 'Test Tomorrow' }),
    ]);
    await open(server, { tab: 'today' });
    expect(await screen.findByText('Test Morning')).toBeTruthy();
    const order = screen.getAllByTestId(/^activity-row-\d+$/).map((row) => row.props.testID);
    expect(order).toEqual(['activity-row-103', 'activity-row-102', 'activity-row-101']);
    expect(screen.queryByText('Test Tomorrow')).toBeNull();
    expect(screen.getByText('Today, Sun 22 Nov')).toBeTruthy();
    expect(screen.getByText('All day')).toBeTruthy();
    expect(server.requests('GET /activities/today')).toHaveLength(1);
  });

  it('says "Nothing is planned for today." when there is nothing', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-23')]);
    await open(server, { tab: 'today' });
    expect(await screen.findByText('Nothing is planned for today.')).toBeTruthy();
    expect(screen.queryAllByTestId(/^activity-row-\d+$/)).toHaveLength(0);
  });

  it("does not show yesterday's kept list under today's heading on a phone that is offline the next morning", async () => {
    unpinToday();
    pinToday('2026-11-23T08:00:00+05:00');
    const server = createFakeServer();
    installActivityRoutes(server, []);
    // The phone kept the list it read yesterday, the 22nd.
    const client = createQueryClient();
    client.setQueryData(todayKey('2026-11-22'), { data: [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yesterday' })], meta: {} });
    const app = await open(server, { client });
    expect(await screen.findByRole('header', { name: 'November 2026' })).toBeTruthy();
    await app.setOnline(false);
    await fireEvent.press(screen.getByRole('radio', { name: 'Today' }));
    expect(await screen.findByTestId('activity-today-error')).toBeTruthy();
    expect(server.requests('GET /activities/today')).toHaveLength(0);
    expect(screen.getByText('Today, Mon 23 Nov')).toBeTruthy();
    expect(screen.queryByText('Test Yesterday')).toBeNull();
  });
});

describe('who may do what', () => {
  it('gives a manager the "Move to..." action on each row and an employee none', async () => {
    const manager = createFakeServer();
    installActivityRoutes(manager, [timed(1, '2026-11-22')]);
    await open(manager);
    const row = await screen.findByTestId('activity-row-101');
    expect(row.props.accessibilityActions).toEqual([{ name: 'move', label: 'Move to...' }]);
  });

  it('gives an employee no move action and no drag', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22')], { manage: false });
    await open(server, { caps: READ_CAPS, session: 'employee' });
    const row = await screen.findByTestId('activity-row-101');
    expect(row.props.accessibilityActions).toBeUndefined();
    expect(within(row).queryByText('Move to...')).toBeNull();
  });

  it('shows the "no access" card to a person without activity.access', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, []);
    await open(server, { caps: [], session: 'employee' });
    expect(await screen.findByTestId('activity-forbidden')).toBeTruthy();
    expect(server.requests('GET /activities')).toHaveLength(0);
  });
});

describe('when something is wrong', () => {
  it('shows an error with "Try again" when the month cannot be read and nothing is cached', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    server.failNext(apiError('bad_request', 'Something went wrong on our side.', 400), { match: 'GET /activities', times: 1 });
    await open(server);
    expect(await screen.findByTestId('activity-day-error')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Test Yoga')).toBeTruthy();
  });

  it('shows the "no access" card, not "Try again", when the server refuses the month', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22')]);
    server.failNext(forbidden("You don't have access to this."), { match: 'GET /activities', times: 1 });
    await open(server);
    expect(await screen.findByTestId('activity-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('activity-day-error')).toBeNull();
  });
});
