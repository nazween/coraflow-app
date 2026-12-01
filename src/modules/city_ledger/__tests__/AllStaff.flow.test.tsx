/**
 * The administrator's side of the city ledger (CL-04, CL-05, ADDITIONS.md 6.2 to 6.5): the Mine / All staff switch and the pane it opens
 * on, the total and the staff count, the search (300 ms debounce, by name or staff ID), the per-staff rows with the "Near limit" pill only
 * from a limit_ratio of 0.8, paging, the Excel / CSV export from an action sheet, and the entry route that always opens All staff.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { downloadAndShare } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden } from '@/testing';

import { focusAfterClosing } from '../testing/focus';
import { openLedger, patient } from '../testing/open';
import { CAPS_ADMIN } from '../testing/portal';

jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), downloadAndShare: jest.fn() }));

patient();
beforeEach(() => {
  resetNetMonitor();
  (downloadAndShare as jest.Mock).mockResolvedValue({ shared: true, fileName: 'city-ledger-2026-12.xlsx' });
});

const paneIs = (name: string) => screen.getByRole('radio', { name }).props.accessibilityState.checked === true;
const rowIds = () => screen.queryAllByTestId(/^ledger-staff-TEST\d{4}$/).map((node) => String(node.props.testID).replace('ledger-staff-', ''));
const search = async (text: string) => fireEvent.changeText(await screen.findByTestId('ledger-admin-search'), text);
const adminRequests = (server: { requests(match: string): { query: Record<string, unknown> }[] }) => server.requests('GET /admin/city-ledger');

describe('who sees what', () => {
  it('shows a staff member no switch, and Limit in the nav bar', async () => {
    await openLedger();
    await screen.findByText('$51.20');

    expect(screen.queryByRole('radio', { name: 'All staff' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Limit' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
  });

  it('gives a staff member the own ledger even on the administrators\' route, with the forbidden state, and asks for nothing', async () => {
    const { server } = await openLedger({ props: { adminRoute: true } });

    expect(await screen.findByTestId('ledger-forbidden')).toBeTruthy();
    expect(server.requests('GET /city-ledger')).toHaveLength(0);
    expect(adminRequests(server)).toHaveLength(0);
  });

  it('gives an administrator the switch, opening on All staff, with Export in the nav bar', async () => {
    await openLedger({ admin: true });

    expect(await screen.findByTestId('ledger-admin-summary')).toBeTruthy();
    expect(paneIs('All staff')).toBe(true);
    expect(paneIs('Mine')).toBe(false);
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Limit' })).toBeNull();
  });

  it('opens on Mine when the route says so, and the switch swaps the pane and the nav button', async () => {
    const { server } = await openLedger({ admin: true, props: { initialPane: 'mine' } });
    expect(await screen.findByText('$51.20')).toBeTruthy();
    expect(paneIs('Mine')).toBe(true);
    expect(screen.getByRole('button', { name: 'Limit' })).toBeTruthy();
    expect(adminRequests(server)).toHaveLength(0);

    await fireEvent.press(screen.getByRole('radio', { name: 'All staff' }));

    expect(await screen.findByTestId('ledger-admin-summary')).toBeTruthy();
    expect(await screen.findByText('5 staff with charges')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Limit' })).toBeNull();
    expect(screen.queryByTestId('ledger-hero')).toBeNull();
  });

  it('opens All staff on the administrators\' route', async () => {
    await openLedger({ admin: true, props: { adminRoute: true, initialPane: 'mine' } });

    expect(await screen.findByText('5 staff with charges')).toBeTruthy();
    expect(paneIs('All staff')).toBe(true);
  });
});

describe('the All staff pane', () => {
  it('shows the total, the staff count and the period, with the near-limit count once every page is in', async () => {
    await openLedger({ admin: true });

    expect(await screen.findByText('All staff, this period')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('ledger-admin-total').props.children).toBe('$307.55'));
    expect(screen.getByText('5 staff with charges')).toBeTruthy();
    expect(within(screen.getByTestId('ledger-admin-near')).getByText('3 near limit')).toBeTruthy();
    expect(screen.getByTestId('period-stepper-label').props.children).toBe('21 Nov – 20 Dec');
  });

  it('lists the people largest amount first, with the ID, the department, the charges and the amount', async () => {
    await openLedger({ admin: true });

    expect(await screen.findByTestId('ledger-staff-TEST0001')).toBeTruthy();
    expect(rowIds()).toEqual(['TEST0001', 'TEST0002', 'TEST0003', 'TEST0004', 'TEST0005']);
    const row = screen.getByTestId('ledger-staff-TEST0001');
    expect(within(row).getByText('Test Person One')).toBeTruthy();
    expect(within(row).getByText('TEST0001 · Front Office · 9 charges')).toBeTruthy();
    expect(within(row).getByText('$88.60')).toBeTruthy();
    expect(within(screen.getByTestId('ledger-staff-TEST0005')).getByText('TEST0005 · Housekeeping · 1 charge')).toBeTruthy();
    expect(screen.getByText('Sorted by amount. Showing 5 of 5.')).toBeTruthy();
  });

  it('shows the "Near limit" pill only from a limit_ratio of 0.8, with an icon and a word', async () => {
    await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');

    // 0.92, 0.8 and 1.25 are near their limit; null (no limit) and 0.79 are not.
    for (const id of ['TEST0001', 'TEST0003', 'TEST0005']) expect(screen.getByTestId(`ledger-staff-${id}-near`)).toBeTruthy();
    for (const id of ['TEST0002', 'TEST0004']) expect(screen.queryByTestId(`ledger-staff-${id}-near`)).toBeNull();
    expect(within(screen.getByTestId('ledger-staff-TEST0001-near')).getByText('Near limit')).toBeTruthy();
    expect(screen.getAllByText('Near limit')).toHaveLength(3);
  });

  it('reads a person as one button that says where it goes', async () => {
    await openLedger({ admin: true });

    const row = await screen.findByTestId('ledger-staff-TEST0001');
    expect(row.props.accessibilityRole).toBe('button');
    expect(row.props.accessibilityLabel).toBe('Test Person One, TEST0001, Front Office, 9 charges, 88 dollars 60 cents, near limit');
    expect(row.props.accessibilityHint).toBe('Opens their charges for this period');
  });

  it('opens a person\'s charges for the period shown', async () => {
    const { app } = await openLedger({ admin: true });

    await fireEvent.press(await screen.findByTestId('ledger-staff-TEST0003'));

    expect(app.router?.push).toHaveBeenCalledWith('/m/city_ledger/admin/TEST0003?month=2026-12');
  });

  it('opens the same person for the period it was stepped to', async () => {
    const { app } = await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0003');
    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));
    expect(await screen.findByText('21 Oct – 20 Nov')).toBeTruthy();

    await fireEvent.press(await screen.findByTestId('ledger-staff-TEST0003'));

    expect(app.router?.push).toHaveBeenCalledWith('/m/city_ledger/admin/TEST0003?month=2026-11');
  });

  it('shows "No charges yet this period" for an empty list', async () => {
    await openLedger({ admin: true, state: { staff: [] } });

    expect(await screen.findByText('No charges yet this period')).toBeTruthy();
    expect(screen.getByText('0 staff with charges')).toBeTruthy();
    expect(screen.queryByTestId('ledger-admin-near')).toBeNull();
  });

  it('shows skeleton rows with the footprint of the list while it loads', async () => {
    let release!: () => void;
    await openLedger({ admin: true, holdAdmin: new Promise<void>((resolve) => (release = resolve)) });

    expect(await screen.findByTestId('ledger-admin-skeleton')).toBeTruthy();
    expect(screen.getByTestId('ledger-admin-summary-skeleton')).toBeTruthy();
    // The search field is on screen from the start, so typing never loses the keyboard.
    expect(screen.getByTestId('ledger-admin-search')).toBeTruthy();
    release();
    expect(await screen.findByTestId('ledger-staff-TEST0001')).toBeTruthy();
  });

  it('says "Couldn\'t load all staff" with Try again, and loads on the retry', async () => {
    const { server } = await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');
    server.failNext(apiError('server_error', 'Something went wrong on our side.', 500), { match: 'GET /admin/city-ledger', times: 1 });
    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));

    expect(await screen.findByText("Couldn't load the staff list")).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('ledger-staff-TEST0001')).toBeTruthy();
  });

  it('shows the forbidden state when the server refuses the list', async () => {
    const { server } = await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');
    server.failNext(forbidden(), { match: 'GET /admin/city-ledger', times: 3 });
    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));

    expect(await screen.findByTestId('ledger-forbidden')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
  });
});

describe('the search', () => {
  it('waits 300 ms of quiet and asks once, with what was typed last', async () => {
    const { server } = await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');
    expect(adminRequests(server)).toHaveLength(1);

    await search('p');
    await search('pe');
    await search('person t');
    // Nothing asked yet: the keys came quicker than 300 ms apart.
    expect(adminRequests(server)).toHaveLength(1);

    await waitFor(() => expect(adminRequests(server)).toHaveLength(2));
    expect(adminRequests(server)[1].query).toEqual({ month: '2026-12', search: 'person t' });
  });

  it('finds a person by name, upper or lower case', async () => {
    await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');

    await search('PERSON TWO');

    await waitFor(() => expect(rowIds()).toEqual(['TEST0002']));
    expect(await screen.findByText('1 person matches')).toBeTruthy();
    // The total and the staff count are the server's for the people who match, so the line above them says so.
    expect(screen.getByText('Matching staff, this period')).toBeTruthy();
    expect(screen.queryByText('All staff, this period')).toBeNull();
    expect(screen.getByText('1 staff with charges')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('ledger-admin-total').props.children).toBe('$72.25'));
  });

  it('names the period of the matching people, and goes back to "All staff" when the search is cleared', async () => {
    await openLedger({ admin: true });
    expect(await screen.findByText('All staff, this period')).toBeTruthy();

    await search('person two');
    expect(await screen.findByText('Matching staff, this period')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));
    expect(await screen.findByText('Matching staff, 21 Oct – 20 Nov')).toBeTruthy();

    await search('');
    expect(await screen.findByText('All staff, 21 Oct – 20 Nov')).toBeTruthy();
    expect(screen.queryByText(/^Matching staff/)).toBeNull();
  });

  it('finds a person by staff ID', async () => {
    await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');

    await search('test0004');

    await waitFor(() => expect(rowIds()).toEqual(['TEST0004']));
  });

  it('says "No one matches" with a hint, and comes back to everyone when the search is cleared', async () => {
    await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');

    await search('zzz');

    expect(await screen.findByText('No one matches “zzz”')).toBeTruthy();
    expect(screen.getByText('Try a name or an employee ID.')).toBeTruthy();

    await search('');
    await waitFor(() => expect(rowIds()).toHaveLength(5));
    expect(screen.queryByText('No one matches “zzz”')).toBeNull();
  });

  it('is a labelled search field', async () => {
    await openLedger({ admin: true });

    const field = await screen.findByTestId('ledger-admin-search');
    expect(field.props.accessibilityLabel).toBe('Search staff');
    expect(field.props.placeholder).toBe('Name or employee ID');
  });
});

describe('paging', () => {
  it('reads the next page of 50 on "Load more", and says how many are shown', async () => {
    const { server } = await openLedger({ admin: true, state: { adminPageSize: 2 } });

    await screen.findByTestId('ledger-staff-TEST0001');
    expect(rowIds()).toEqual(['TEST0001', 'TEST0002']);
    expect(screen.getByText('Sorted by amount. Showing 2 of 5.')).toBeTruthy();
    // The totals are of the whole period; the near-limit count waits until every person is on the phone.
    expect(screen.getByText('5 staff with charges')).toBeTruthy();
    expect(screen.queryByTestId('ledger-admin-near')).toBeNull();

    await fireEvent.press(screen.getByTestId('ledger-admin-more'));
    await waitFor(() => expect(rowIds()).toHaveLength(4));
    await fireEvent.press(screen.getByTestId('ledger-admin-more'));
    await waitFor(() => expect(rowIds()).toHaveLength(5));

    expect(screen.queryByTestId('ledger-admin-more')).toBeNull();
    expect(screen.getByText('Sorted by amount. Showing 5 of 5.')).toBeTruthy();
    expect(within(await screen.findByTestId('ledger-admin-near')).getByText('3 near limit')).toBeTruthy();
    expect(adminRequests(server).map((request) => request.query.page)).toEqual([undefined, '2', '3']);
  });
});

describe('export', () => {
  it('opens an action sheet that names the period and the staff, with Excel, CSV and Cancel', async () => {
    await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');

    await fireEvent.press(screen.getByRole('button', { name: 'Export' }));

    expect(await screen.findByText('Export 21 Nov – 20 Dec for 5 staff')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Excel (.xlsx)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'CSV' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(downloadAndShare).not.toHaveBeenCalled();
  });

  it('downloads the Excel file of the period with the person\'s own sign-in', async () => {
    await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');
    await fireEvent.press(screen.getByRole('button', { name: 'Export' }));

    await fireEvent.press(await screen.findByRole('button', { name: 'Excel (.xlsx)' }));

    await waitFor(() => expect(downloadAndShare).toHaveBeenCalledTimes(1));
    expect(downloadAndShare).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/admin/city-ledger/export?month=2026-12&format=xlsx',
        fileName: 'city-ledger-2026-12.xlsx',
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    );
    expect(typeof (downloadAndShare as jest.Mock).mock.calls[0][0].getToken).toBe('function');
  });

  it('downloads the CSV of the period the person stepped to', async () => {
    await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');
    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));
    await screen.findByText('21 Oct – 20 Nov');
    await fireEvent.press(screen.getByRole('button', { name: 'Export' }));

    await fireEvent.press(await screen.findByRole('button', { name: 'CSV' }));

    await waitFor(() => expect(downloadAndShare).toHaveBeenCalledTimes(1));
    expect(downloadAndShare).toHaveBeenCalledWith(
      expect.objectContaining({ url: '/admin/city-ledger/export?month=2026-11&format=csv', fileName: 'city-ledger-2026-11.csv', mime: 'text/csv' }),
    );
  });

  it('shows the server\'s own sentence when it refuses the file', async () => {
    (downloadAndShare as jest.Mock).mockRejectedValue({ code: 'rate_limited', message: 'Ten exports a minute is the most. Try again soon.' });
    await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');
    await fireEvent.press(screen.getByRole('button', { name: 'Export' }));

    await fireEvent.press(await screen.findByRole('button', { name: 'CSV' }));

    expect(await screen.findByText('Ten exports a minute is the most. Try again soon.')).toBeTruthy();
  });

  it('is off while the phone has no connection', async () => {
    const { app } = await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');

    await app.setOnline(false);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Export' }).props.accessibilityState).toMatchObject({ disabled: true }));
    expect(downloadAndShare).not.toHaveBeenCalled();
  });
});

describe('focus after the export sheet closes', () => {
  it('goes back to the Export button in the nav bar that opened it', async () => {
    await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');

    const opener = await focusAfterClosing(
      () => fireEvent.press(screen.getByTestId('ledger-nav-export')),
      'action-sheet',
      'action-sheet-cancel',
    );

    expect(opener).toBe('ledger-nav-export');
    // Cancelled: no file was asked for, and the pane is as it was.
    expect(downloadAndShare).not.toHaveBeenCalled();
    expect(screen.getByTestId('ledger-staff-TEST0001')).toBeTruthy();
  });
});

describe('offline', () => {
  it('keeps the list and the total, and says "Offline. Ledger as of HH:MM"', async () => {
    const { app } = await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');

    await app.setOnline(false);

    const banner = await screen.findByTestId('ledger-offline');
    expect(within(banner).getByText(/^Offline\. Ledger as of \d{2}:\d{2}$/)).toBeTruthy();
    expect(screen.getByTestId('ledger-staff-TEST0001')).toBeTruthy();
    expect(screen.getByText('5 staff with charges')).toBeTruthy();
    expect(CAPS_ADMIN).toContain('city_ledger.admin');
  });

  it('says so for a period with nothing in memory, instead of a skeleton that waits for ever', async () => {
    const { app, server } = await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');
    await app.setOnline(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));

    expect(await screen.findByText("Couldn't load the staff list")).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.getByTestId('ledger-admin-summary-unavailable')).toBeTruthy();
    expect(screen.queryByTestId('ledger-admin-skeleton')).toBeNull();
    expect(screen.queryByTestId('ledger-admin-summary-skeleton')).toBeNull();
    expect(adminRequests(server)).toHaveLength(1);
  });

  it('says so for a new search with nothing in memory, and keeps the search field', async () => {
    const { app } = await openLedger({ admin: true });
    await screen.findByTestId('ledger-staff-TEST0001');
    await app.setOnline(false);

    await search('person two');

    expect(await screen.findByText("Couldn't load the staff list")).toBeTruthy();
    expect(screen.queryByTestId('ledger-admin-skeleton')).toBeNull();
    expect(screen.getByTestId('ledger-admin-search')).toBeTruthy();
  });
});
