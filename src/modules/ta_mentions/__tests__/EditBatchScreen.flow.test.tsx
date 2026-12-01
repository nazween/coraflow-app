/**
 * The Edit mentions screen through the harness: the log form filled from a batch, on a stand-in portal that answers as the
 * real routes do. One group per behaviour of the task: what the form starts from, what an edit sends and says, what a 403
 * says, the online-only rule, and who may open the form at all.
 */
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createTestQueryClient, notFound, renderWithApp, validationFailed } from '@/testing';

import { EditBatchScreen } from '../screens/EditBatchScreen';
import { EDIT_REFUSAL_MESSAGE, PEOPLE, SEED, detailJson, seedBatches, taMentionsPortal, type TaMentionsPortal } from '../testing/portal';
import manifest from '../module';

// A test renderer has no native views, so findNodeHandle finds nothing: give any ref'd view a handle (as the sheets' own tests do).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

// The module is not written to the phone's disk in these tests: the app saves the cache a second after a change, and a save
// from the test before can otherwise land after the storage was emptied and come back as "saved" data in the next one.
const NOT_PERSISTED = [{ ...manifest, persist: false }];
const CAPS = ['ta_mentions.access', 'ta_mentions.log', 'ta_mentions.menu'];
const BATCH = SEED.FIRST_PERIOD;
/** The fixture employee, whom the seed batch mentions. */
const EMPLOYEE_ID = 9004;
/** What a person who may log, but did not log this batch, is told. */
const NOT_YOURS = 'You can only change mentions you posted';

let nodeHandle: jest.SpyInstance;
let canGoBack: jest.SpyInstance;

beforeEach(() => {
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

async function open(options: { portal?: TaMentionsPortal; caps?: string[]; session?: 'admin' | 'hod'; offline?: boolean; client?: ReturnType<typeof createTestQueryClient> } = {}) {
  const portal = options.portal ?? taMentionsPortal();
  const app = await renderWithApp(<EditBatchScreen id={String(BATCH)} />, {
    session: options.session ?? 'admin',
    caps: options.caps ?? CAPS,
    server: portal.server,
    manifests: NOT_PERSISTED,
    offline: options.offline,
    client: options.client,
  });
  return { app, portal, server: portal.server };
}

const patches = (server: TaMentionsPortal['server']) => server.requests(`PATCH /ta-mentions/batches/${BATCH}`);
const listed = () => screen.queryAllByTestId(/^ta-edit-row-\d+$/).map((row) => Number(row.props.testID.slice('ta-edit-row-'.length)));
const idOf = (name: string): number => {
  const found = PEOPLE.find((item) => item.name === name);
  if (!found) throw new Error(`No such test person: ${name}`);
  return found.id;
};
const count = (name: string) => within(screen.getByTestId(`ta-edit-count-${idOf(name)}`));
const more = (name: string) => fireEvent.press(count(name).getByRole('button', { name: `One more ${name}` }));

describe('what the form starts from', () => {
  it('is the log form, filled from the batch: its month, its label and its people with their counts', async () => {
    await open();
    await screen.findByTestId('ta-edit-save');

    expect(within(screen.getByTestId('ta-edit-month')).getByText('November 2026')).toBeTruthy();
    expect(screen.getByTestId('ta-edit-label').props.value).toBe('21 Oct - 20 Nov 2026');
    expect(listed()).toEqual([103, 101, EMPLOYEE_ID, 104]);
    expect(count('Test Person Three').getByText('7')).toBeTruthy();
    expect(count('Test Person Four').getByText('1')).toBeTruthy();
    expect(within(screen.getByTestId('ta-edit-totals')).getByText('4 people · 16 mentions')).toBeTruthy();
    // It says what saving does: the post is changed, and nobody is told a second time.
    expect(screen.getByText('Saving changes the post in the staff feed. Staff are not told again.')).toBeTruthy();
    expect(screen.getByTestId('ta-edit-save').props.accessibilityLabel).toBe('Save changes');
  });

  it('starts from what the server holds now, not from a copy kept on the phone', async () => {
    const portal = taMentionsPortal();
    const client = createTestQueryClient();
    // An older copy is in the phone's cache: another manager changed the label on the website since.
    client.setQueryData(['ta_mentions', 'batch', BATCH], {
      data: detailJson({ ...seedBatches()[1], period_label: 'A label from yesterday' }),
      meta: {},
    });
    await open({ portal, client });

    expect(await screen.findByTestId('ta-edit-save')).toBeTruthy();
    expect(screen.getByTestId('ta-edit-label').props.value).toBe('21 Oct - 20 Nov 2026');
  });

  it('says it is offline, and offers "Try again", when a copy is saved and the phone has no connection', async () => {
    const portal = taMentionsPortal();
    const client = createTestQueryClient();
    // A copy of the batch is on the phone, from a visit while it was online. It is a moment old, so nothing would read the
    // batch again for its own sake, and it is older than the server's word: its label is not the server's any more.
    client.setQueryData(['ta_mentions', 'batch', BATCH], {
      data: detailJson({ ...seedBatches()[1], period_label: 'A label from yesterday' }),
      meta: {},
    });

    // Offline: the edit screen is opened on a phone without a connection that holds that copy. The form waits for the
    // server's own answer, which cannot come, so the screen says why instead of showing a skeleton that never ends.
    const { app } = await open({ portal, client, offline: true });

    expect(await screen.findByTestId('ta-edit-offline', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByTestId('ta-edit-loading')).toBeNull();
    expect(screen.queryByTestId('ta-edit-save')).toBeNull();

    // With the connection back, the read is made and the form comes from it, never from the copy.
    await app.setOnline(true);
    expect(await screen.findByTestId('ta-edit-save', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByTestId('ta-edit-offline')).toBeNull();
    expect(screen.getByTestId('ta-edit-label').props.value).toBe('21 Oct - 20 Nov 2026');
  });
});

describe('an edit', () => {
  it('sends the whole form by count, highest first, says the changes are saved, and goes back to the batch', async () => {
    const { portal, server, app } = await open();
    await screen.findByTestId('ta-edit-save');

    await more('Test Person One');
    await more('Test Person One');
    await fireEvent.press(screen.getByTestId('ta-edit-remove-104'));
    expect(listed()).toEqual([103, 101, EMPLOYEE_ID]);

    await fireEvent.press(screen.getByTestId('ta-edit-save'));

    expect(await screen.findByText('Changes saved.')).toBeTruthy();
    await waitFor(() => expect(patches(server)).toHaveLength(1));
    const [sent] = patches(server);
    expect(sent.path).toBe(`/ta-mentions/batches/${BATCH}`);
    expect(sent.body).toEqual({
      month: '2026-11',
      period_label: '21 Oct - 20 Nov 2026',
      entries: [
        { employee_id: 103, mention_count: 7 },
        { employee_id: 101, mention_count: 7 },
        { employee_id: EMPLOYEE_ID, mention_count: 3 },
      ],
    });
    // The batch on the server is what was sent, and the same feed post was changed: nobody is told again.
    expect(portal.batches.find((batch) => batch.id === BATCH)?.entries.map((entry) => [entry.person.id, entry.count])).toEqual([
      [103, 7],
      [101, 7],
      [EMPLOYEE_ID, 3],
    ]);
    expect(portal.told).toEqual(['feed post updated']);
    // The batch the server answered with is in the cache, so the screen behind paints it at once.
    expect(app.client.getQueryData<{ data: { total_mentions: number } }>(['ta_mentions', 'batch', BATCH])?.data).toMatchObject({ total_mentions: 17 });
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
  });

  it('sends a label that was cleared as no label', async () => {
    const { server } = await open();
    await screen.findByTestId('ta-edit-save');

    await fireEvent.changeText(screen.getByTestId('ta-edit-label'), '   ');
    await fireEvent.press(screen.getByTestId('ta-edit-save'));
    await screen.findByText('Changes saved.');

    await waitFor(() => expect(patches(server)).toHaveLength(1));
    expect('period_label' in (patches(server)[0].body as object)).toBe(false);
  });

  it('puts a refusal about a row under that row, and keeps the form', async () => {
    const portal = taMentionsPortal();
    portal.server.patch(
      `/ta-mentions/batches/:id`,
      () => validationFailed({ 'entries.2.mention_count': ['The entries.2.mention count must be at least 1.'] }, 'Please check the form.'),
    );
    const { app } = await open({ portal });
    await screen.findByTestId('ta-edit-save');

    await fireEvent.press(screen.getByTestId('ta-edit-save'));

    // Here the screen and the body have the same order: the third row in both is the fixture employee's.
    expect(await screen.findByTestId(`ta-edit-row-error-${EMPLOYEE_ID}`)).toBeTruthy();
    expect(screen.getByText('The entries.2.mention count must be at least 1.')).toBeTruthy();
    expect(listed()).toEqual([103, 101, EMPLOYEE_ID, 104]);
    expect(app.router?.back).not.toHaveBeenCalled();
  });

  it('says "You can only change mentions you posted" when the server answers 403, and keeps the form', async () => {
    const portal = taMentionsPortal();
    portal.server.patch(`/ta-mentions/batches/:id`, () => apiError('forbidden', EDIT_REFUSAL_MESSAGE, 403));
    const { app } = await open({ portal });
    await screen.findByTestId('ta-edit-save');

    await fireEvent.press(screen.getByTestId('ta-edit-save'));

    const refused = await screen.findByTestId('ta-edit-refused');
    expect(within(refused).getByText(NOT_YOURS)).toBeTruthy();
    expect(screen.queryByText('Changes saved.')).toBeNull();
    expect(app.router?.back).not.toHaveBeenCalled();
    expect(listed()).toEqual([103, 101, EMPLOYEE_ID, 104]);
  });

  it('is online only: without a connection Save is switched off, says why, and nothing is sent', async () => {
    const { server, app } = await open();
    await screen.findByTestId('ta-edit-save');
    await app.setOnline(false);

    expect(await screen.findByText("Offline · changes can't be saved")).toBeTruthy();
    expect(screen.getByTestId('ta-edit-save').props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(screen.getByTestId('ta-edit-save'));
    expect(patches(server)).toHaveLength(0);
  });
});

describe('who may open the form', () => {
  it('tells a person who may log, but did not log this batch, that they can only change their own', async () => {
    const { server } = await open({ session: 'hod' });

    const refused = await screen.findByTestId('ta-edit-forbidden', {}, { timeout: 8000 });
    expect(within(refused).getByText(NOT_YOURS)).toBeTruthy();
    expect(screen.queryByTestId('ta-edit-save')).toBeNull();
    expect(patches(server)).toHaveLength(0);
  });

  it('offers the form to an Admin for somebody else’s batch', async () => {
    await open({ session: 'admin' });
    await screen.findByTestId('ta-edit-save');
    expect(listed()).toEqual([103, 101, EMPLOYEE_ID, 104]);
  });

  it('shows the forbidden state to somebody who may not log, and asks for nothing', async () => {
    const { server } = await open({ caps: ['ta_mentions.access'] });

    expect(await screen.findByTestId('ta-edit-forbidden', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(server.requests('GET /ta-mentions/batches/2')).toHaveLength(0);
  });

  it('shows a kind state when the batch is not there any more', async () => {
    const portal = taMentionsPortal();
    portal.server.get('/ta-mentions/batches/:id', () => notFound());
    await open({ portal });

    expect(await screen.findByTestId('ta-edit-not-found', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("We can't find that batch")).toBeTruthy();
  });
});
