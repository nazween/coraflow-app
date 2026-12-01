/**
 * The Batch screen through the harness: the real screen, the confirm sheet and the toasts, on a stand-in portal that
 * answers as the real routes do. One group per behaviour of the task: what the batch shows, who is offered Edit and
 * Delete, the delete and its confirm, what a 403 says, the online-only rule, and the states of a screen.
 */
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden, noContent, notFound, ok, renderWithApp } from '@/testing';

import { BatchScreen } from '../screens/BatchScreen';
import { EDIT_REFUSAL_MESSAGE, SEED, detailJson, taMentionsPortal, type TaMentionsPortal } from '../testing/portal';
import manifest from '../module';

// A test renderer has no native views, so findNodeHandle finds nothing: give any ref'd view a handle (as the sheets' own tests do).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

// The module is not written to the phone's disk in these tests: the app saves the cache a second after a change, and a save
// from the test before can otherwise land after the storage was emptied and come back as "saved" data in the next one.
const NOT_PERSISTED = [{ ...manifest, persist: false }];
const CAPS = ['ta_mentions.access', 'ta_mentions.log', 'ta_mentions.menu'];
/** What a person who may log, but did not log this batch, is told. */
const NOT_YOURS = 'You can only change mentions you posted';
const QUESTION = 'Delete this batch?';

let nodeHandle: jest.SpyInstance;
let canGoBack: jest.SpyInstance;

beforeEach(() => {
  // While the confirm sheet is open the screen behind it is hidden from a screen reader: the tests look at both.
  configure({ defaultIncludeHiddenElements: true });
  resetNetMonitor();
  nodeHandle = jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  canGoBack = jest.spyOn(router, 'canGoBack').mockReturnValue(true);
});

// Only this file's own spies are put back: restoring every mock would also undo the ones the test harness made.
afterEach(() => {
  nodeHandle.mockRestore();
  canGoBack.mockRestore();
});

async function open(options: { portal?: TaMentionsPortal; caps?: string[]; session?: 'admin' | 'hod'; id?: number; offline?: boolean } = {}) {
  const portal = options.portal ?? taMentionsPortal();
  const app = await renderWithApp(<BatchScreen id={String(options.id ?? SEED.FIRST_PERIOD)} />, {
    session: options.session ?? 'admin',
    caps: options.caps ?? CAPS,
    server: portal.server,
    manifests: NOT_PERSISTED,
    offline: options.offline,
  });
  return { app, portal, server: portal.server };
}

const deletes = (server: TaMentionsPortal['server']) => server.requests(`DELETE /ta-mentions/batches/${SEED.FIRST_PERIOD}`);
const deleteRow = () => screen.getByTestId('ta-batch-delete');

describe('what the batch shows', () => {
  it('shows the month, the period, who logged it and when, and the people ranked by their mentions', async () => {
    await open();

    const head = await screen.findByTestId('ta-batch-head');
    expect(within(head).getByText('November 2026')).toBeTruthy();
    expect(within(head).getByText('21 Oct - 20 Nov 2026')).toBeTruthy();

    expect(screen.getByLabelText('Logged by: Test Admin')).toBeTruthy();
    expect(screen.getByLabelText('People: 4')).toBeTruthy();
    expect(screen.getByLabelText('Mentions: 16')).toBeTruthy();

    // Highest count first, each with its position, read as one sentence.
    expect(screen.getByLabelText('1., Test Person Three, Kitchen, 7 mentions')).toBeTruthy();
    expect(screen.getByLabelText('2., Test Person One, Front Office, 5 mentions')).toBeTruthy();
    expect(screen.getByLabelText('3., Test Employee, Test Kitchen, 3 mentions')).toBeTruthy();
    expect(screen.getByLabelText('4., Test Person Four, Spa, 1 mention')).toBeTruthy();
    expect(screen.getAllByTestId(/^ta-batch-entry-\d+$/).map((row) => row.props.testID)).toEqual([
      'ta-batch-entry-1',
      'ta-batch-entry-2',
      'ta-batch-entry-3',
      'ta-batch-entry-4',
    ]);
    // The position is a number in digits of equal width, not a picture.
    const position = StyleSheet.flatten(within(screen.getByTestId('ta-batch-entry-1')).getByText('1').props.style);
    expect(position.fontVariant).toContain('tabular-nums');
    expect(screen.getByText('4 people · 16 mentions')).toBeTruthy();
  });

  it('names the month of a batch that has no period label', async () => {
    await open({ id: SEED.OCTOBER });

    const head = await screen.findByTestId('ta-batch-head');
    expect(within(head).getByText('October 2026')).toBeTruthy();
    expect(within(head).getByText('No period label')).toBeTruthy();
  });
});

describe('who is offered Edit and Delete', () => {
  it('offers both to the author, and to an Admin for somebody else’s batch', async () => {
    await open();
    await screen.findByTestId('ta-batch-delete');
    expect(screen.getByRole('button', { name: 'Edit mentions' })).toBeTruthy();

    await open({ id: SEED.OCTOBER, session: 'hod' });
    await screen.findByTestId('ta-batch-delete');
    expect(screen.getByRole('button', { name: 'Edit mentions' })).toBeTruthy();
  });

  it('offers neither to a person who did not log the batch', async () => {
    await open({ session: 'hod' });
    await screen.findByTestId('ta-batch-head');

    expect(screen.queryByTestId('ta-batch-delete')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit mentions' })).toBeNull();
  });

  it('opens the edit form of this batch', async () => {
    const { app } = await open();
    await screen.findByTestId('ta-batch-head');

    await fireEvent.press(screen.getByRole('button', { name: 'Edit mentions' }));

    expect(app.router?.push).toHaveBeenCalledWith('/m/ta_mentions/batches/2/edit');
  });
});

describe('the delete', () => {
  it('asks first, and keeps the batch when the person cancels', async () => {
    const { portal, server, app } = await open();
    await screen.findByTestId('ta-batch-delete');

    await fireEvent.press(deleteRow());

    expect(await screen.findByText(QUESTION)).toBeTruthy();
    expect(await screen.findByText('The batch and its post in the staff feed will be removed. This cannot be undone.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByText(QUESTION)).toBeNull());
    expect(deletes(server)).toHaveLength(0);
    expect(portal.batches).toHaveLength(3);
    expect(app.router?.back).not.toHaveBeenCalled();
  });

  it('sends one delete with a key, and the batch and its feed post are gone', async () => {
    const { portal, server, app } = await open();
    await screen.findByTestId('ta-batch-delete');

    await fireEvent.press(deleteRow());
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Batch deleted.')).toBeTruthy();
    await waitFor(() => expect(deletes(server)).toHaveLength(1));
    const [sent] = deletes(server);
    expect(sent.idempotencyKey).toBeTruthy();
    // The route ran once: the batch is gone, with its feed post, and the screen behind it is back.
    expect(server.applied(`DELETE /ta-mentions/batches/${SEED.FIRST_PERIOD}`)).toHaveLength(1);
    expect(portal.batches.map((batch) => batch.id)).toEqual([SEED.OCTOBER, SEED.RUNNING]);
    expect(portal.told).toEqual(['feed post removed']);
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
    // Nothing keeps showing the deleted batch from the phone's memory.
    expect(app.client.getQueryData(['ta_mentions', 'batch', SEED.FIRST_PERIOD])).toBeUndefined();
  });

  it('sends the delete again under the same key when its answer was lost', async () => {
    const { portal, server } = await open();
    await screen.findByTestId('ta-batch-delete');
    // The server deleted it, but its answer never reached the phone.
    server.dropResponse({ match: `DELETE /ta-mentions/batches/${SEED.FIRST_PERIOD}` });

    await fireEvent.press(deleteRow());
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deletes(server)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText(QUESTION)).toBeNull());
    expect(portal.batches).toHaveLength(2);

    await fireEvent.press(await screen.findByTestId('ta-batch-delete'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Batch deleted.')).toBeTruthy();
    const sent = deletes(server);
    expect(sent).toHaveLength(2);
    expect(sent[1].idempotencyKey).toBe(sent[0].idempotencyKey);
    expect(sent.map((request) => request.replayed)).toEqual([false, true]);
    // The route ran once.
    expect(server.applied(`DELETE /ta-mentions/batches/${SEED.FIRST_PERIOD}`)).toHaveLength(1);
    expect(portal.told).toEqual(['feed post removed']);
  });

  it('says "You can only change mentions you posted" when the server refuses with a 403, and keeps the batch', async () => {
    const portal = taMentionsPortal();
    // The same pattern as the stand-in's own route, so this one is the one that answers.
    portal.server.delete(
      '/ta-mentions/batches/:id',
      () => apiError('forbidden', EDIT_REFUSAL_MESSAGE, 403),
      { idempotency: 'required' },
    );
    const { app } = await open({ portal });
    await screen.findByTestId('ta-batch-delete');

    await fireEvent.press(deleteRow());
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));

    const refused = await screen.findByTestId('ta-batch-refusal', {}, { timeout: 8000 });
    expect(within(refused).getByText(NOT_YOURS)).toBeTruthy();
    expect(screen.queryByText('Batch deleted.')).toBeNull();
    expect(app.router?.back).not.toHaveBeenCalled();
    expect(portal.batches).toHaveLength(3);
    // The batch is still there to see.
    expect(screen.getByTestId('ta-batch-head')).toBeTruthy();
  });

  it('is online only: without a connection the row is switched off, says why, and nothing is sent', async () => {
    const { server, app } = await open();
    await screen.findByTestId('ta-batch-delete');
    await app.setOnline(false);

    expect(await screen.findByText('Connect to delete this batch.')).toBeTruthy();
    expect(deleteRow().props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(deleteRow());
    expect(deletes(server)).toHaveLength(0);
    expect(screen.queryByText(QUESTION)).toBeNull();
  });

  it('goes back to the list when the screen was the first of its stack', async () => {
    canGoBack.mockReturnValue(false);
    const { app } = await open();
    await screen.findByTestId('ta-batch-delete');

    await fireEvent.press(deleteRow());
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await screen.findByText('Batch deleted.');

    expect(app.router?.replace).toHaveBeenCalledWith('/m/ta_mentions/batches');
  });

  it('does not go back when the person left the screen while the delete was on its way', async () => {
    const portal = taMentionsPortal();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The server holds its answer back until the person has left.
    portal.server.delete(
      '/ta-mentions/batches/:id',
      async () => {
        await held;
        return noContent();
      },
      { idempotency: 'required' },
    );
    const { app, server } = await open({ portal });
    await screen.findByTestId('ta-batch-delete');
    await fireEvent.press(deleteRow());
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deletes(server)).toHaveLength(1));

    await app.unmount();
    release();

    // The batch is still taken out of the phone's memory, but nobody is moved on from a screen that is gone: going back
    // now would take one more screen away.
    await waitFor(() => expect(app.client.getQueryData(['ta_mentions', 'batch', SEED.FIRST_PERIOD])).toBeUndefined());
    expect(app.router?.back).not.toHaveBeenCalled();
    expect(app.router?.replace).not.toHaveBeenCalled();
  });
});

describe('the states of the screen', () => {
  it('shows a skeleton with the footprint of the detail while the batch is on its way', async () => {
    const portal = taMentionsPortal();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    portal.server.get('/ta-mentions/batches/:id', async () => {
      await held;
      return ok(detailJson(portal.batches[1]));
    });
    await open({ portal });

    expect(await screen.findByTestId('ta-batch-loading')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeTruthy();
    expect(screen.queryByTestId('ta-batch-head')).toBeNull();
    release();
    await screen.findByTestId('ta-batch-head');
    expect(screen.queryByTestId('ta-batch-loading')).toBeNull();
  });

  it('shows a kind state when the batch is not there any more', async () => {
    const portal = taMentionsPortal();
    portal.server.get('/ta-mentions/batches/:id', () => notFound());
    const { app } = await open({ portal });

    expect(await screen.findByTestId('ta-batch-not-found', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("We can't find that batch")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    // The button says only "Back": it goes to wherever this screen was opened from, which is usually but not always the list.
    await fireEvent.press(within(screen.getByTestId('ta-batch-not-found')).getByRole('button', { name: 'Back' }));
    expect(app.router?.back).toHaveBeenCalled();
  });

  it('shows the forbidden state to somebody who may not log, and asks for nothing', async () => {
    const { server } = await open({ caps: ['ta_mentions.access'] });

    expect(await screen.findByTestId('ta-batch-forbidden', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(server.requests('GET /ta-mentions/batches/2')).toHaveLength(0);
  });

  it('shows the forbidden state when the server refuses a person the app thought may log', async () => {
    const portal = taMentionsPortal();
    portal.server.get('/ta-mentions/batches/:id', () => forbidden());
    await open({ portal });

    expect(await screen.findByTestId('ta-batch-forbidden', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByTestId('ta-batch-delete')).toBeNull();
  });

  it('shows an error with "Try again" that loads the batch when it is pressed', async () => {
    const portal = taMentionsPortal();
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /ta-mentions/batches/:id', times: 5 });
    await open({ portal });

    expect(await screen.findByTestId('ta-batch-error', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("Couldn't load the batch")).toBeTruthy();
    portal.server.clearFailures();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByTestId('ta-batch-head');
  });

  it('keeps the saved batch without a connection, and says so', async () => {
    const { app, portal } = await open();
    await screen.findByTestId('ta-batch-head');
    const firstReads = portal.server.requests('GET /ta-mentions/batches/2').length;
    await app.setOnline(false);

    expect(await screen.findByTestId('ta-batch-offline-note')).toBeTruthy();
    expect(screen.getByTestId('ta-batch-head')).toBeTruthy();
    expect(portal.server.requests('GET /ta-mentions/batches/2').length).toBe(firstReads);
  });

  it('says the batch cannot be loaded when the phone is offline from the start, and offers "Try again"', async () => {
    const { app } = await open({ offline: true });

    expect(await screen.findByTestId('ta-batch-offline', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.queryByTestId('ta-batch-loading')).toBeNull();

    // "Try again" asks for the batch again. Without a connection the screen keeps saying so; with it, the batch comes.
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByTestId('ta-batch-offline')).toBeTruthy();

    await app.setOnline(true);
    expect(await screen.findByTestId('ta-batch-head', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByTestId('ta-batch-offline')).toBeNull();
  });
});
