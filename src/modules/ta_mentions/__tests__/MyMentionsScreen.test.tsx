/**
 * The My mentions screen through the harness: the real screen on a stand-in portal that answers as the real routes do. The
 * screen is for everybody who is signed in, so every test signs in as the fixture employee, who may not log.
 *
 * One group per behaviour of the task: the first paint of the numeral from `/current`, the months and the history from
 * `/mine`, the empty state for a person with no mentions, and the states of a screen.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden, ok, renderWithApp } from '@/testing';

import { MyMentionsScreen } from '../screens/MyMentionsScreen';
import { EMPLOYEE, EMPLOYEE_TOTALS, PERIOD_LABEL, SEED, mineJson, taMentionsPortal, type TaMentionsPortal } from '../testing/portal';
import manifest from '../module';

/** What a person who is signed in holds, and nothing more. */
// The module is not written to the phone's disk in these tests: the app saves the cache a second after a change, and a save
// from the test before can otherwise land after the storage was emptied and come back as "saved" data in the next one.
const NOT_PERSISTED = [{ ...manifest, persist: false }];
const ONLY_ACCESS = ['ta_mentions.access'];
/** "December 2026", as the website's page says it. */
const PERIOD_NAME = 'December 2026';
/** The id of a history row of the stand-in: the batch and the person it mentions (the fixture employee). */
const rowId = (batchId: number) => batchId * 1000 + EMPLOYEE.id;

async function open(options: { portal?: TaMentionsPortal; offline?: boolean } = {}) {
  const portal = options.portal ?? taMentionsPortal();
  const app = await renderWithApp(<MyMentionsScreen />, { session: 'employee', caps: ONLY_ACCESS, server: portal.server, manifests: NOT_PERSISTED, offline: options.offline });
  return { app, portal, server: portal.server };
}

// The connection monitor is read through the real hook, so each test starts from the phone the harness sets up.
let canGoBack: jest.SpyInstance;

beforeEach(() => {
  resetNetMonitor();
  canGoBack = jest.spyOn(router, 'canGoBack').mockReturnValue(true);
});

// Only this file's own spy is put back: restoring every mock would also undo the ones the test harness made.
afterEach(() => {
  canGoBack.mockRestore();
});

/** Holds the answer of a route until `release` is called. */
function hold() {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { held, release };
}

describe('the numeral', () => {
  it('paints the running-period total from /current before /mine has answered', async () => {
    const portal = taMentionsPortal();
    const mine = hold();
    portal.server.get('/ta-mentions/mine', async () => {
      await mine.held;
      return ok(mineJson(portal.batches, EMPLOYEE.id));
    });
    const { server } = await open({ portal });

    // The small answer is there, and the numeral with it; the lists are still on their way.
    const total = await screen.findByTestId('ta-mine-total');
    expect(total.props.accessibilityLabel).toBe(String(EMPLOYEE_TOTALS.runningPeriod));
    expect(server.requests('GET /ta-mentions/current')).toHaveLength(1);
    expect(server.requests('GET /ta-mentions/mine')).toHaveLength(1);
    expect(screen.queryByTestId('ta-mine-months')).toBeNull();
    expect(screen.getByText(`for ${PERIOD_NAME} · ${PERIOD_LABEL}`)).toBeTruthy();

    mine.release();
    // The lists follow from /mine, which says the same number.
    expect(await screen.findByTestId('ta-mine-month-2026-11')).toBeTruthy();
    expect(screen.getByTestId('ta-mine-total').props.accessibilityLabel).toBe(String(EMPLOYEE_TOTALS.runningPeriod));
  });

  it('ends on its number as it counts up, and tells a screen reader the number from the start', async () => {
    await open();

    expect(await screen.findByTestId('ta-mine-total', {}, { timeout: 8000 })).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('ta-mine-total').props.children).toBe(String(EMPLOYEE_TOTALS.runningPeriod)));
  });

  it('keeps the total /mine gives when /current says something older', async () => {
    const portal = taMentionsPortal();
    portal.server.get('/ta-mentions/current', () => ok({ has_data: true, total: EMPLOYEE_TOTALS.runningPeriod - 1, month: '2026-12', month_name: PERIOD_NAME, period_label: PERIOD_LABEL }));
    await open({ portal });

    expect(await screen.findByTestId('ta-mine-months')).toBeTruthy();
    expect(screen.getByTestId('ta-mine-total').props.accessibilityLabel).toBe(String(EMPLOYEE_TOTALS.runningPeriod));
  });

  it('shows a zero, not a dash, when /current says there is nothing', async () => {
    const portal = taMentionsPortal([]);
    await open({ portal });

    const total = await screen.findByTestId('ta-mine-total');
    expect(total.props.accessibilityLabel).toBe('0');
  });

  it('goes to the Home tab when nothing is under this screen (a link or a push opened it)', async () => {
    canGoBack.mockReturnValue(false);
    const { app } = await open();
    await screen.findByTestId('ta-mine-history');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(app.router?.back).not.toHaveBeenCalled();
    expect(app.router?.replace).toHaveBeenCalledWith('/(tabs)/home');
  });
});

describe('the lists', () => {
  it('lists the months with their totals, newest first', async () => {
    await open();

    const months = await screen.findByTestId('ta-mine-months');
    const rows = within(months).getAllByTestId(/^ta-mine-month-\d{4}-\d{2}$/);
    expect(rows.map((row) => row.props.testID)).toEqual(['ta-mine-month-2026-11', 'ta-mine-month-2026-10']);
    expect(within(months).getByLabelText(`November 2026: ${EMPLOYEE_TOTALS.november} mentions`)).toBeTruthy();
    expect(within(months).getByLabelText(`October 2026: ${EMPLOYEE_TOTALS.october} mentions`)).toBeTruthy();
    expect(within(months).getByText('November 2026')).toBeTruthy();
    expect(within(months).getByText(String(EMPLOYEE_TOTALS.november))).toBeTruthy();
  });

  it('lists every time the person was mentioned, newest first: how many, in which period, who logged it, and the day', async () => {
    await open();

    const history = await screen.findByTestId('ta-mine-history');
    expect(within(history).getAllByTestId(/^ta-mine-row-\d+$/).map((row) => row.props.testID)).toEqual([
      `ta-mine-row-${rowId(SEED.RUNNING)}`,
      `ta-mine-row-${rowId(SEED.FIRST_PERIOD)}`,
      `ta-mine-row-${rowId(SEED.OCTOBER)}`,
    ]);
    const newest = within(history).getByTestId(`ta-mine-row-${rowId(SEED.RUNNING)}`);
    expect(within(newest).getByText('6 mentions')).toBeTruthy();
    expect(within(newest).getByText(`${PERIOD_LABEL} · Logged by Test Admin`)).toBeTruthy();
    expect(within(newest).getByText('23 Nov')).toBeTruthy();
    // The batch of October has no label: its month stands in.
    const oldest = within(history).getByTestId(`ta-mine-row-${rowId(SEED.OCTOBER)}`);
    expect(within(oldest).getByText('2 mentions')).toBeTruthy();
    expect(within(oldest).getByText('October 2026 · Logged by Test Hod')).toBeTruthy();
    expect(within(history).getByText('3 times')).toBeTruthy();
    // A screen reader hears the period that is on screen: the label of the one, the month of the other.
    expect(within(history).getByLabelText('6 mentions, Nov 21 - Dec 20, 2026, logged by Test Admin, 23 Nov')).toBeTruthy();
    expect(within(history).getAllByLabelText(/^2 mentions, October 2026, logged by Test Hod, /)).toHaveLength(1);
  });

  it('is for everybody who is signed in: nothing of logging is asked for', async () => {
    const { server } = await open();

    await screen.findByTestId('ta-mine-history');
    expect(server.requests('GET /ta-mentions')).toHaveLength(0);
    expect(server.requests('GET /ta-mentions/batches')).toHaveLength(0);
  });

  it('keeps the months and the history without a connection, and says so', async () => {
    const { app, server } = await open();    await screen.findByTestId('ta-mine-history');
    const reads = server.requests('GET /ta-mentions/mine').length;
    await app.setOnline(false);

    expect(await screen.findByTestId('ta-mine-offline-note')).toBeTruthy();
    expect(screen.getByTestId('ta-mine-history')).toBeTruthy();
    expect(server.requests('GET /ta-mentions/mine')).toHaveLength(reads);
  });
});

describe('a person with no mentions', () => {
  it('sees a kind empty state instead of two empty lists, under a zero', async () => {
    await open({ portal: taMentionsPortal([]) });

    const empty = await screen.findByTestId('ta-mine-empty');
    expect(within(empty).getByText('No mentions yet')).toBeTruthy();
    expect(within(empty).getByText('When a guest names you in a review and it is logged, it will show here.')).toBeTruthy();
    expect(screen.getByTestId('ta-mine-total').props.accessibilityLabel).toBe('0');
    expect(screen.queryByTestId('ta-mine-months')).toBeNull();
    expect(screen.queryByTestId('ta-mine-history')).toBeNull();
  });
});

describe('the states of the screen', () => {
  it('shows a skeleton while the first answers are on their way', async () => {
    const portal = taMentionsPortal();
    const both = hold();
    portal.server.get('/ta-mentions/current', async () => {
      await both.held;
      return ok({ has_data: false, total: 0, month: null, month_name: null, period_label: null });
    });
    portal.server.get('/ta-mentions/mine', async () => {
      await both.held;
      return ok({ monthly_summary: [], history: [], current_period_total: 0, current_period: '', period_label: '' });
    });
    await open({ portal });

    expect(await screen.findByTestId('ta-mine-loading')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeTruthy();
    expect(screen.queryByTestId('ta-mine-total')).toBeNull();
    both.release();
    await screen.findByTestId('ta-mine-empty');
    expect(screen.queryByTestId('ta-mine-loading')).toBeNull();
  });

  it('shows an error with "Try again" that loads the mentions again when it is pressed', async () => {
    const portal = taMentionsPortal();
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /ta-mentions/mine', times: 5 });
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /ta-mentions/current', times: 5 });
    await open({ portal });

    expect(await screen.findByTestId('ta-mine-error', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("Couldn't load your mentions")).toBeTruthy();
    portal.server.clearFailures();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByTestId('ta-mine-history');
  });

  it('says the mentions cannot be loaded when the phone is offline from the start', async () => {
    await open({ offline: true });

    expect(await screen.findByTestId('ta-mine-offline', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
  });

  it('shows the forbidden state when the server refuses', async () => {
    const portal = taMentionsPortal();
    portal.server.get('/ta-mentions/mine', () => forbidden());
    portal.server.get('/ta-mentions/current', () => forbidden());
    await open({ portal });

    expect(await screen.findByTestId('ta-mine-forbidden', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});
