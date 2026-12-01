/**
 * The Batches screen through the harness: the real list on a stand-in portal that answers as the real routes do. One group
 * per behaviour of the task: 20 batches to a page, newest first, what a row says, where it opens, and the states of a list.
 */
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden, renderWithApp } from '@/testing';

import { BatchesScreen } from '../screens/BatchesScreen';
import { SEED, taMentionsPortal, type TaMentionsPortal } from '../testing/portal';
import manifest from '../module';

// The module is not written to the phone's disk in these tests: the app saves the cache a second after a change, and a save
// from the test before can otherwise land after the storage was emptied and come back as "saved" data in the next one.
const NOT_PERSISTED = [{ ...manifest, persist: false }];
const CAPS = ['ta_mentions.access', 'ta_mentions.log', 'ta_mentions.menu'];
// The connection monitor is read through the real hook, so each test starts from the phone the harness sets up.
let canGoBack: jest.SpyInstance;

beforeEach(() => {
  // The list draws its states inside the list's own container, which the test renderer may hide.
  configure({ defaultIncludeHiddenElements: true });
  resetNetMonitor();
  canGoBack = jest.spyOn(router, 'canGoBack').mockReturnValue(true);
});

// Only this file's own spy is put back: restoring every mock would also undo the ones the test harness made.
afterEach(() => {
  canGoBack.mockRestore();
});

/** The start of every row's test id. */
const ROW = 'ta-batches-row-';

async function open(options: { portal?: TaMentionsPortal; caps?: string[]; offline?: boolean } = {}) {
  const portal = options.portal ?? taMentionsPortal();
  const app = await renderWithApp(<BatchesScreen />, {
    session: 'admin',
    caps: options.caps ?? CAPS,
    server: portal.server,
    manifests: NOT_PERSISTED,
    offline: options.offline,
  });
  return { app, portal, server: portal.server };
}

/** The ids of the rows on screen, top to bottom. */
const shown = () => screen.queryAllByTestId(new RegExp(`^${ROW}\\d+$`)).map((row) => Number(row.props.testID.slice(ROW.length)));
const reads = (server: TaMentionsPortal['server']) => server.requests('GET /ta-mentions/batches');

/** The stand-in with 22 more batches, logged a day apart, after the three seeds. */
function crowdedPortal(): TaMentionsPortal {
  const portal = taMentionsPortal();
  for (let id = 4; id <= 25; id += 1) {
    portal.batches.push({ ...portal.batches[2], id, created_at: `2026-11-${String(id).padStart(2, '0')}T08:00:00+05:00` });
  }
  return portal;
}

/**
 * The first page of the crowded stand-in, in the order of the website: by the day a batch was logged. The seeds are in it
 * too: the one logged on the 23rd at ten comes after the batch of the 23rd at eight, and the one of the 18th at half two
 * after that of the 18th at eight.
 */
const FIRST_PAGE = [25, 24, SEED.RUNNING, 23, 22, 21, 20, 19, SEED.FIRST_PERIOD, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8];

describe('the list', () => {
  it('asks for the first page as the server numbers it, and shows 20 batches at most, newest first', async () => {
    const { server } = await open({ portal: crowdedPortal() });

    await waitFor(() => expect(shown().length).toBeGreaterThan(0));
    // The list draws what fits on screen; the server gave the first page of 20, in its own order.
    expect(FIRST_PAGE.slice(0, shown().length)).toEqual(shown());
    expect(reads(server)).toHaveLength(1);
    expect(reads(server)[0].query.page).toBe('1');
    expect((reads(server)[0].response as { data: unknown[] }).data).toHaveLength(20);
  });

  it('shows the three seeds newest first', async () => {
    await open();

    await waitFor(() => expect(shown()).toEqual([SEED.RUNNING, SEED.FIRST_PERIOD, SEED.OCTOBER]));
  });

  it('says of each batch its month, period label, who logged it, and how many people and mentions', async () => {
    await open();
    const row = await screen.findByTestId(`${ROW}${SEED.FIRST_PERIOD}`);

    expect(within(row).getByText('November 2026')).toBeTruthy();
    expect(within(row).getByText('21 Oct - 20 Nov 2026 · Logged by Test Admin')).toBeTruthy();
    expect(within(row).getByText('4 people · 16 mentions')).toBeTruthy();
    // The batch of October has no label: its month stands in.
    const oldest = screen.getByTestId(`${ROW}${SEED.OCTOBER}`);
    expect(within(oldest).getByText('Logged by Test Hod')).toBeTruthy();
  });

  it('opens the batch', async () => {
    const { app } = await open();

    await fireEvent.press(await screen.findByTestId(`${ROW}${SEED.FIRST_PERIOD}`));

    expect(app.router?.push).toHaveBeenCalledWith(`/m/ta_mentions/batches/${SEED.FIRST_PERIOD}`);
  });

  it('goes back, or to the log form when nothing is under the list (a link opened it)', async () => {
    canGoBack.mockReturnValue(false);
    const { app } = await open();
    await screen.findByTestId(`${ROW}${SEED.RUNNING}`);

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(app.router?.back).not.toHaveBeenCalled();
    expect(app.router?.replace).toHaveBeenCalledWith('/m/ta_mentions');
  });

  it('is kind and clear when no batch was logged', async () => {
    await open({ portal: taMentionsPortal([]) });

    const empty = await screen.findByTestId('ta-batches-list-empty');
    expect(within(empty).getByText('No batches yet')).toBeTruthy();
    expect(within(empty).getByText('The batches that are logged will appear here.')).toBeTruthy();
  });
});

describe('the states of the list', () => {
  it('shows the forbidden state to somebody who may not log, and asks for nothing', async () => {
    const { server } = await open({ caps: ['ta_mentions.access'] });

    expect(await screen.findByTestId('ta-batches-list-forbidden')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(reads(server)).toHaveLength(0);
  });

  it('shows the forbidden state when the server refuses a person the app thought may log', async () => {
    const portal = taMentionsPortal();
    portal.server.get('/ta-mentions/batches', () => forbidden());
    await open({ portal });

    expect(await screen.findByTestId('ta-batches-list-forbidden')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('shows an error with "Try again" that loads the list when it is pressed', async () => {
    const portal = taMentionsPortal();
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /ta-mentions/batches', times: 5 });
    await open({ portal });

    expect(await screen.findByTestId('ta-batches-list-error', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("Couldn't load the batches")).toBeTruthy();
    portal.server.clearFailures();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByTestId(`${ROW}${SEED.RUNNING}`);
  });

  it('says the list cannot be loaded when the phone is offline from the start', async () => {
    await open({ offline: true });

    // It says what is wrong and offers to try again, instead of skeletons for ever; no row is drawn.
    expect(await screen.findByTestId('ta-batches-offline')).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(shown()).toEqual([]);
  });

  it('keeps the saved rows without a connection, and says so', async () => {
    const { app, server } = await open();
    await screen.findByTestId(`${ROW}${SEED.RUNNING}`);
    const before = reads(server).length;
    await app.setOnline(false);

    expect(await screen.findByTestId('ta-batches-offline-note')).toBeTruthy();
    expect(screen.getByTestId(`${ROW}${SEED.RUNNING}`)).toBeTruthy();
    expect(reads(server)).toHaveLength(before);
  });
});
