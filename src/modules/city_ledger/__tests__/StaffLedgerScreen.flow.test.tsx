/**
 * One person's charges for a ledger administrator (CL-06, CL-07): the person and the period, the total, every charge by day, the
 * amount edit (a sheet, then a question, then PATCH; online only; the total comes from the server's answer), and what the edit
 * makes stale (the All staff lists, the person's own ledger and Home).
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import home from '@/modules/home/module';
import { apiError, createFakeServer, forbidden, ok, renderApp, validationFailed, type RoutedHarness } from '@/testing';

import manifest from '../module';
import { focusAfterClosing } from '../testing/focus';
import { openStaff, patient } from '../testing/open';
import { CAPS_ADMIN, createPortalState, installLedgerRoutes, tx } from '../testing/portal';

patient();
beforeEach(() => resetNetMonitor());

const total = () => screen.getByTestId('staff-ledger-total').props.children as string;
const totalIs = (text: string) => waitFor(() => expect(total()).toBe(text));
const AMOUNT = 'ledger-edit-amount';

/** Opens the edit sheet of one charge. */
async function edit(id: number) {
  await fireEvent.press(await screen.findByTestId(`staff-ledger-charges-row-${id}`));
  return screen.findByText('Edit amount');
}

describe('the page', () => {
  it('shows the person, their total and their charges oldest first, by day', async () => {
    const { server } = await openStaff();

    expect(await screen.findByText('Test Person One')).toBeTruthy();
    expect(screen.getByText('TEST0001 · Front Office')).toBeTruthy();
    await totalIs('$50.50');
    expect(screen.getByText('Total this period')).toBeTruthy();
    expect(screen.getByText('2 charges')).toBeTruthy();
    expect(screen.getByText('Yesterday · Sat 21 Nov')).toBeTruthy();
    expect(screen.getByText('Today · Sun 22 Nov')).toBeTruthy();
    const rows = screen.queryAllByTestId(/^staff-ledger-charges-row-/).map((node) => node.props.testID);
    expect(rows).toEqual(['staff-ledger-charges-row-201', 'staff-ledger-charges-row-202']);
    expect(within(screen.getByTestId('staff-ledger-charges-row-202')).getByText('$30.50')).toBeTruthy();
    expect(server.requests('GET /admin/city-ledger/staff/:staffId')[0].query).toEqual({ month: '2026-12' });
  });

  it('opens the period the list was showing', async () => {
    const { server } = await openStaff({ props: { month: '2026-11' } });

    expect(await screen.findByText('21 Oct – 20 Nov')).toBeTruthy();
    expect(server.requests('GET /admin/city-ledger/staff/:staffId')[0].query).toEqual({ month: '2026-11' });
  });

  it('falls back to the running period when the link names something that is not a period', async () => {
    const { server } = await openStaff({ props: { month: 'soon' } });

    expect(await screen.findByText('21 Nov – 20 Dec')).toBeTruthy();
    await screen.findByText('Test Person One');
    expect(server.requests('GET /admin/city-ledger/staff/:staffId')[0].query).toEqual({ month: '2026-12' });
  });

  it('steps to another period with the same stepper', async () => {
    const { server } = await openStaff();
    await screen.findByText('Test Person One');

    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));

    expect(await screen.findByText('21 Oct – 20 Nov')).toBeTruthy();
    await waitFor(() => expect(server.requests('GET /admin/city-ledger/staff/:staffId').some((request) => request.query.month === '2026-11')).toBe(true));
    expect(await screen.findByText('Total, 21 Oct – 20 Nov')).toBeTruthy();
  });

  it('shows a staff code that matches no user by the code, with the charges still listed', async () => {
    await openStaff({ staffId: 'TEST0042', state: { staffCharges: { TEST0042: [tx({ id: 300, amount: 4, check_num: null, items: [] })] } } });

    // The staff code is the bar title before the ledger answers, so the charge count has to be waited for.
    expect((await screen.findAllByText('TEST0042')).length).toBeGreaterThan(0);
    expect(await screen.findByText('1 charge')).toBeTruthy();
  });

  it('shows "No charges this period" for a person with none', async () => {
    await openStaff({ staffId: 'TEST0002' });

    expect(await screen.findByText('No charges this period')).toBeTruthy();
    expect(screen.getByText('0 charges')).toBeTruthy();
    await totalIs('$0.00');
  });

  it('shows skeletons while loading, and an error with Try again', async () => {
    let release!: () => void;
    const { server } = await openStaff({ holdStaff: new Promise<void>((resolve) => (release = resolve)) });

    expect(await screen.findByTestId('staff-ledger-summary-skeleton')).toBeTruthy();
    expect(screen.getByTestId('ledger-charges-skeleton')).toBeTruthy();
    release();
    await screen.findByText('Test Person One');

    server.failNext(apiError('server_error', 'Something went wrong on our side.', 500), { match: 'GET /admin/city-ledger/staff/:staffId', times: 1 });
    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));
    expect(await screen.findByText("Couldn't load their charges")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText("Couldn't load their charges")).toBeNull());
  });

  it('keeps the charges offline, with "Offline. Ledger as of HH:MM"', async () => {
    const { app } = await openStaff();
    await screen.findByText('Test Person One');

    await app.setOnline(false);

    const banner = await screen.findByTestId('staff-ledger-offline');
    expect(within(banner).getByText(/^Offline\. Ledger as of \d{2}:\d{2}$/)).toBeTruthy();
    expect(screen.getByTestId('staff-ledger-charges-row-201')).toBeTruthy();
  });

  it('is the forbidden state without city_ledger.admin, and asks the server for nothing', async () => {
    const { server } = await openStaff({ caps: ['city_ledger.access', 'city_ledger.menu'] });

    expect(await screen.findByTestId('staff-ledger-forbidden')).toBeTruthy();
    expect(server.requests('GET /admin/city-ledger/staff/:staffId')).toHaveLength(0);
  });

  it('is the forbidden state when the server refuses', async () => {
    const { server } = await openStaff();
    await screen.findByText('Test Person One');
    server.failNext(forbidden(), { match: 'GET /admin/city-ledger/staff/:staffId', times: 3 });
    await fireEvent.press(screen.getByRole('button', { name: 'Previous period' }));

    expect(await screen.findByTestId('staff-ledger-forbidden')).toBeTruthy();
  });

  it('says "We can\'t find that person" for a code that is not a staff code, and asks nothing', async () => {
    const { server } = await openStaff({ staffId: 'not a code!' });

    expect(await screen.findByTestId('staff-ledger-not-found')).toBeTruthy();
    expect(server.requests('GET /admin/city-ledger/staff/:staffId')).toHaveLength(0);
  });
});

describe('the amount edit', () => {
  it('opens a sheet with the charge and its amount, and Save waits for a different amount', async () => {
    await openStaff();
    await screen.findByText('Test Person One');

    await edit(202);

    expect(screen.getByText('Test Restaurant · 08:30 · Check 50002')).toBeTruthy();
    expect(screen.getByTestId(AMOUNT).props.value).toBe('30.50');
    expect(screen.getByRole('button', { name: 'Save amount' }).props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.changeText(screen.getByTestId(AMOUNT), '35');
    expect(screen.getByRole('button', { name: 'Save amount' }).props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('asks first, then sends PATCH with an idempotency key, and updates the charge and the total from the answer', async () => {
    // The portal's total holds 10.00 that no listed charge shows: only the answer can say 65.00.
    const { server } = await openStaff({ state: { staffExtra: { TEST0001: 10 } } });
    await screen.findByText('Test Person One');
    await totalIs('$60.50');
    await edit(202);
    await fireEvent.changeText(screen.getByTestId(AMOUNT), '35');

    await fireEvent.press(screen.getByRole('button', { name: 'Save amount' }));

    expect(await screen.findByText('Change this amount?')).toBeTruthy();
    expect(screen.getByText("Test Restaurant: $30.50 will become $35.00. Test Person One's totals are recalculated.")).toBeTruthy();
    expect(server.requests('PATCH /admin/city-ledger/transactions/:id')).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Change amount' }));

    expect(await screen.findByText('Amount changed')).toBeTruthy();
    const [sent] = server.requests('PATCH /admin/city-ledger/transactions/:id');
    expect(sent.path).toBe('/admin/city-ledger/transactions/202');
    expect(sent.body).toEqual({ amount: 35 });
    expect(sent.idempotencyKey).toBeTruthy();
    await totalIs('$65.00');
    expect(within(screen.getByTestId('staff-ledger-charges-row-202')).getByText('$35.00')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Edit amount')).toBeNull());
  });

  it('sends nothing when the question is cancelled, and keeps the sheet open', async () => {
    const { server } = await openStaff();
    await screen.findByText('Test Person One');
    await edit(201);
    await fireEvent.changeText(screen.getByTestId(AMOUNT), '25');
    await fireEvent.press(screen.getByRole('button', { name: 'Save amount' }));
    await screen.findByText('Change this amount?');

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByText('Change this amount?')).toBeNull());
    expect(server.requests('PATCH /admin/city-ledger/transactions/:id')).toHaveLength(0);
    expect(screen.getByText('Edit amount')).toBeTruthy();
  });

  it('allows an amount of 0 and writes it with two decimals', async () => {
    const { server } = await openStaff();
    await screen.findByText('Test Person One');
    await edit(201);
    await fireEvent.changeText(screen.getByTestId(AMOUNT), '0');
    await fireEvent.press(screen.getByRole('button', { name: 'Save amount' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Change amount' }));

    await screen.findByText('Amount changed');
    expect(server.requests('PATCH /admin/city-ledger/transactions/:id')[0].body).toEqual({ amount: 0 });
    await totalIs('$30.50');
  });

  it('marks a typed amount that is not an amount, in words, and cannot save it', async () => {
    await openStaff();
    await screen.findByText('Test Person One');
    await edit(201);

    await fireEvent.changeText(screen.getByTestId(AMOUNT), '12.345');
    expect(await screen.findByText('Use at most two decimals.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save amount' }).props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.changeText(screen.getByTestId(AMOUNT), 'abc');
    expect(await screen.findByText('Use numbers only, like 60.00.')).toBeTruthy();
  });

  it('shows the server\'s words on the field when it refuses the amount', async () => {
    const { server } = await openStaff();
    await screen.findByText('Test Person One');
    server.failNext(validationFailed({ amount: ['The amount must be 99999999.99 or less.'] }), { match: 'PATCH /admin/city-ledger/transactions/:id' });
    await edit(201);
    await fireEvent.changeText(screen.getByTestId(AMOUNT), '25');
    await fireEvent.press(screen.getByRole('button', { name: 'Save amount' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Change amount' }));

    expect((await screen.findAllByText('The amount must be 99999999.99 or less.')).length).toBeGreaterThan(0);
    expect(screen.getByText('Edit amount')).toBeTruthy();
    expect(screen.queryByText('Amount changed')).toBeNull();
  });

  it('is online only: offline, a charge says "Needs a connection" and opens nothing', async () => {
    const { app } = await openStaff();
    await screen.findByText('Test Person One');
    await app.setOnline(false);
    await screen.findByTestId('staff-ledger-offline');

    await fireEvent.press(screen.getByTestId('staff-ledger-charges-row-201'));

    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(screen.queryByText('Edit amount')).toBeNull();
  });

  it('is online only: with the connection lost while the sheet is open, Save asks nothing and sends nothing', async () => {
    const { app, server } = await openStaff();
    await screen.findByText('Test Person One');
    await edit(201);
    await fireEvent.changeText(screen.getByTestId(AMOUNT), '25');
    await app.setOnline(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Save amount' }));

    expect(await screen.findByText('Needs a connection', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText('Change this amount?')).toBeNull();
    expect(server.requests('PATCH /admin/city-ledger/transactions/:id')).toHaveLength(0);
  });

  it('reads a charge as a button that says it edits the amount', async () => {
    await openStaff();

    const row = await screen.findByTestId('staff-ledger-charges-row-201');
    expect(row.props.accessibilityRole).toBe('button');
    expect(row.props.accessibilityLabel).toBe('Freedom Shop, 20 dollars, Groceries, 08:10, check 50001. Edit the amount');
  });
});

describe('focus after the edit sheet closes', () => {
  it('goes back to the charge row that opened it', async () => {
    await openStaff();
    const row = await screen.findByTestId('staff-ledger-charges-row-201');

    const opener = await focusAfterClosing(() => fireEvent.press(row), 'ledger-edit');

    expect(opener).toBe('staff-ledger-charges-row-201');
  });
});

describe('what an amount edit makes stale', () => {
  it('asks GET /home once more after a good edit: the new amount changes the Home ledger numbers', async () => {
    const server = createFakeServer();
    installLedgerRoutes(server, createPortalState());
    server.get('/home', ok({ profile: 'admin' }));
    // The whole app, as on the phone, with Home's own tab: it stays mounted under the staff screen, so its summary is a query that is on screen.
    const app: RoutedHarness = await renderApp({ session: 'admin', caps: CAPS_ADMIN, server, manifests: [manifest, { ...home, persist: false }] });
    await screen.findByTestId('home-screen');
    await waitFor(() => expect(server.requests('GET /home')).toHaveLength(1));

    await act(async () => {
      router.push('/m/city_ledger/admin/TEST0001' as never);
    });
    await screen.findByText('Test Person One');
    await edit(202);
    await fireEvent.changeText(screen.getByTestId(AMOUNT), '35');
    await fireEvent.press(screen.getByRole('button', { name: 'Save amount' }));
    await screen.findByText('Change this amount?');
    const before = server.requests('GET /home').length;

    await fireEvent.press(screen.getByRole('button', { name: 'Change amount' }));

    expect(await screen.findByText('Amount changed')).toBeTruthy();
    await waitFor(() => expect(server.requests('GET /home')).toHaveLength(before + 1));
    // The page itself takes the new charge and total from the answer: it is not read again.
    expect(server.requests('GET /admin/city-ledger/staff/:staffId')).toHaveLength(1);
    expect(app.pathname()).toBe('/m/city_ledger/admin/TEST0001');
  });
});
