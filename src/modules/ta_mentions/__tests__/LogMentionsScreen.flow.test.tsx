/**
 * The Log mentions screen through the harness: the real screen, the staff picker, the sheets and the toasts, on a stand-in
 * portal that answers as the real routes do. One group per behaviour of the task: the form and its order, the rule that a person
 * is never on the list twice, what a save sends and says, a refusal on a row, sending a save again after a lost answer, the
 * people who may not log, and the states of a screen.
 */
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden, ok, renderWithApp, validationFailed } from '@/testing';

import { LogMentionsScreen } from '../screens/LogMentionsScreen';
import { PEOPLE, detailJson, taMentionsPortal, type PortalPerson, type TaMentionsPortal } from '../testing/portal';
import manifest from '../module';

// A test renderer has no native views, so findNodeHandle finds nothing: give any ref'd view a handle (as the sheets' own tests do).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

// The module is not written to the phone's disk in these tests: the app saves the cache a second after a change, and a save
// from the test before can otherwise land after the storage was emptied and come back as "saved" data in the next one.
const NOT_PERSISTED = [{ ...manifest, persist: false }];
const CAPS = ['ta_mentions.access', 'ta_mentions.log', 'ta_mentions.menu'];
/** The sentence for a write whose answer never arrived. */
const NO_ANSWER = 'Check your connection and try again.';
const NOTE = 'Saving posts this list to the staff feed and tells all staff.';
/** What the server says when it refuses the whole list. */
const NO_ROWS = 'The entries field must have at least 1 item.';

let nodeHandle: jest.SpyInstance;
let canGoBack: jest.SpyInstance;

beforeEach(() => {
  // While a sheet is open the screen behind it is hidden from a screen reader, and so is the toast: the tests look at both.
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

async function open(options: { portal?: TaMentionsPortal; caps?: string[]; offline?: boolean } = {}) {
  const portal = options.portal ?? taMentionsPortal();
  const app = await renderWithApp(<LogMentionsScreen />, {
    session: 'admin',
    caps: options.caps ?? CAPS,
    server: portal.server,
    manifests: NOT_PERSISTED,
    offline: options.offline,
  });
  return { app, portal, server: portal.server };
}

const person = (name: string): PortalPerson => {
  const found = PEOPLE.find((item) => item.name === name);
  if (!found) throw new Error(`No such test person: ${name}`);
  return found;
};
const idOf = (name: string) => person(name).id;

/** The people on the form, top to bottom (nobody when the list is empty). */
const listed = () => screen.queryAllByTestId(/^ta-log-row-\d+$/).map((row) => Number(row.props.testID.slice('ta-log-row-'.length)));
const count = (name: string) => within(screen.getByTestId(`ta-log-count-${idOf(name)}`));
const more = (name: string) => count(name).getByRole('button', { name: `One more ${name}` });
const posts = (server: TaMentionsPortal['server']) => server.requests('POST /ta-mentions');

async function ready() {
  await screen.findByTestId('ta-log-save');
}

/** Presses "Add person" and picks a name from the picker. */
async function add(name: string) {
  await fireEvent.press(screen.getByTestId('ta-log-add'));
  await fireEvent.press(await screen.findByTestId(`ta-log-picker-row-${person(name).staff_id}`));
  return screen.findByTestId(`ta-log-row-${idOf(name)}`);
}

describe('the form', () => {
  it('opens on the month the server gives, with no rows, and says above Save what saving does', async () => {
    const { server, app } = await open();
    await ready();

    expect(within(screen.getByTestId('ta-log-month')).getByText('November 2026')).toBeTruthy();
    expect(screen.getByTestId('ta-log-label').props.value).toBe('');
    expect(listed()).toEqual([]);
    expect(screen.getByTestId('ta-log-add')).toBeTruthy();
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(screen.getByTestId('ta-log-save').props.accessibilityLabel).toBe('Save & post to feed');
    expect(screen.getByTestId('ta-log-month').props.accessibilityLabel).toBeUndefined();

    const [sent] = server.requests('GET /ta-mentions');
    expect(sent.bearer).toBe(app.token);
  });

  it('steps the month back and forth', async () => {
    await open();
    await ready();

    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    expect(within(screen.getByTestId('ta-log-month')).getByText('December 2026')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));
    expect(within(screen.getByTestId('ta-log-month')).getByText('October 2026')).toBeTruthy();
  });

  it('adds people through the picker, each with one mention to start', async () => {
    const { server } = await open();
    await ready();

    await add('Test Person One');
    await add('Test Person Three');

    expect(listed()).toEqual([101, 103]);
    expect(count('Test Person One').getByText('1')).toBeTruthy();
    const one = screen.getByTestId('ta-log-row-101');
    expect(within(one).getByText('Test Person One')).toBeTruthy();
    expect(within(one).getByText('Front Office')).toBeTruthy();
    expect(within(screen.getByTestId('ta-log-row-103')).getByText('Kitchen')).toBeTruthy();
    expect(within(screen.getByTestId('ta-log-totals')).getByText('2 people · 2 mentions')).toBeTruthy();

    // The picker searched with what was typed: nothing yet.
    expect(server.requests('GET /ta-mentions/employees').every((request) => request.query.q === undefined)).toBe(true);
    expect(posts(server)).toHaveLength(0);
  });

  it('finds a person by name, staff ID or department', async () => {
    const { server } = await open();
    await ready();
    await fireEvent.press(screen.getByTestId('ta-log-add'));
    await screen.findByTestId('ta-log-picker-row-TEST0101');

    await fireEvent.changeText(screen.getByTestId('ta-log-picker-search'), 'TEST0103');
    // The search runs after a short pause, with what was typed.
    await waitFor(() => expect(server.requests('GET /ta-mentions/employees').map((request) => request.query.q)).toEqual([undefined, 'TEST0103']));
    await fireEvent.press(await screen.findByTestId('ta-log-picker-row-TEST0103'));

    expect(await screen.findByTestId('ta-log-row-103')).toBeTruthy();
  });

  it('sets a count with the stepper, from 1 to 999', async () => {
    await open();
    await ready();
    await add('Test Person One');

    expect(count('Test Person One').getByRole('button', { name: 'One less Test Person One' }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(more('Test Person One'));
    expect(count('Test Person One').getByText('2')).toBeTruthy();
    expect(count('Test Person One').getByRole('button', { name: 'One less Test Person One' }).props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('sorts the rows by count as they change, and leaves equal counts in the order they were added', async () => {
    await open();
    await ready();
    await add('Test Person One');
    await add('Test Person Two');
    expect(listed()).toEqual([101, 102]);

    await fireEvent.press(more('Test Person Two'));
    await fireEvent.press(more('Test Person Two'));
    // Three beats one: Two moves to the top.
    expect(listed()).toEqual([102, 101]);

    await fireEvent.press(more('Test Person One'));
    await fireEvent.press(more('Test Person One'));
    // Equal counts keep the order they had: Two is still above One.
    expect(listed()).toEqual([102, 101]);

    await fireEvent.press(more('Test Person One'));
    expect(listed()).toEqual([101, 102]);
  });

  it('takes a row off the list', async () => {
    await open();
    await ready();
    await add('Test Person One');
    await add('Test Person Two');

    await fireEvent.press(screen.getByTestId('ta-log-remove-101'));

    await waitFor(() => expect(listed()).toEqual([102]));
    expect(within(screen.getByTestId('ta-log-totals')).getByText('1 person · 1 mention')).toBeTruthy();
  });

  it('takes a label up to 255 characters', async () => {
    await open();
    await ready();
    await fireEvent.changeText(screen.getByTestId('ta-log-label'), '  Nov 21 - Dec 20, 2026  ');
    expect(screen.getByTestId('ta-log-label').props.value).toBe('  Nov 21 - Dec 20, 2026  ');
    expect(screen.getByTestId('ta-log-label').props.maxLength).toBe(255);
  });
});

describe('a person is never on the list twice', () => {
  it('does not offer, in the picker, a person who is on the form already', async () => {
    await open();
    await ready();
    await add('Test Person One');

    await fireEvent.press(screen.getByTestId('ta-log-add'));

    expect(await screen.findByTestId('ta-log-picker-row-TEST0102')).toBeTruthy();
    expect(screen.queryByTestId('ta-log-picker-row-TEST0101')).toBeNull();
  });

  it('keeps one row when the picker hands back somebody who is on the form under another staff code', async () => {
    const portal = taMentionsPortal();
    await open({ portal });
    await ready();
    await add('Test Person One');
    // The picker leaves people out by staff code, so it cannot know this is the same person: the form must, by id.
    portal.server.get('/ta-mentions/employees', () =>
      ok([...PEOPLE.filter((item) => item.id !== 101), { ...person('Test Person One'), staff_id: 'TEST9101' }]),
    );

    await fireEvent.press(screen.getByTestId('ta-log-add'));
    await fireEvent.press(await screen.findByTestId('ta-log-picker-row-TEST9101'));

    await waitFor(() => expect(screen.queryByTestId('ta-log-picker')).toBeNull());
    expect(listed()).toEqual([101]);
    expect(count('Test Person One').getByText('1')).toBeTruthy();
    expect(await screen.findByText('Test Person One is already on the list.')).toBeTruthy();
  });

  it('tells the person in the picker that people on the list are left out', async () => {
    await open();
    await ready();
    await fireEvent.press(screen.getByTestId('ta-log-add'));
    expect(await screen.findByText('People already on the list are not shown.')).toBeTruthy();
  });
});

describe('saving', () => {
  it('posts the rows by count, highest first, says it is posted to the staff feed and opens the batch', async () => {
    const portal = taMentionsPortal();
    const { app, server } = await open({ portal });
    await ready();
    await add('Test Person One');
    await add('Test Person Two');
    await fireEvent.press(more('Test Person Two'));
    await fireEvent.press(more('Test Person Two'));
    await fireEvent.changeText(screen.getByTestId('ta-log-label'), '  Nov 21 - Dec 20, 2026 ');
    await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));

    await fireEvent.press(screen.getByTestId('ta-log-save'));

    expect(await screen.findByText('Posted to the staff feed.')).toBeTruthy();
    const [sent] = posts(server);
    expect(sent.path).toBe('/ta-mentions');
    expect(sent.body).toEqual({
      month: '2026-10',
      period_label: 'Nov 21 - Dec 20, 2026',
      entries: [
        { employee_id: 102, mention_count: 3 },
        { employee_id: 101, mention_count: 1 },
      ],
    });
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBeTruthy();

    // The batch is opened, and it is the one the server made.
    expect(app.router?.replace).toHaveBeenCalledWith('/m/ta_mentions/batches/4');
    const cached = app.client.getQueryData<{ data: { id: number; total_mentions: number } }>(['ta_mentions', 'batch', 4]);
    expect(cached?.data).toMatchObject({ id: 4, total_mentions: 4 });
    // One feed post, so one all-staff push.
    expect(portal.told).toEqual(['feed post']);
    // The form is ready for the next batch.
    expect(listed()).toEqual([]);
    expect(screen.getByTestId('ta-log-label').props.value).toBe('');
  });

  it('makes the Home summary and the Feed list stale, so Home and the Feed read again', async () => {
    const { app } = await open();
    await ready();
    // Both were read a moment ago and still count as fresh, so nothing would read them again on its own.
    app.client.setQueryData(['home', 'summary'], { data: null, meta: {} });
    app.client.setQueryData(['feed', 'list'], { data: null, meta: {} });
    expect(app.client.getQueryState(['home', 'summary'])?.isInvalidated).toBe(false);
    expect(app.client.getQueryState(['feed', 'list'])?.isInvalidated).toBe(false);

    await add('Test Person One');
    await fireEvent.press(screen.getByTestId('ta-log-save'));
    await screen.findByText('Posted to the staff feed.');

    expect(app.client.getQueryState(['home', 'summary'])?.isInvalidated).toBe(true);
    expect(app.client.getQueryState(['feed', 'list'])?.isInvalidated).toBe(true);
  });

  it('asks for at least one person before it sends anything', async () => {
    const { server } = await open();
    await ready();

    await fireEvent.press(screen.getByTestId('ta-log-save'));

    expect(await screen.findByText('Add at least one person.')).toBeTruthy();
    expect(posts(server)).toHaveLength(0);
  });

  it('will not post the same save twice while the first is on its way', async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const portal = taMentionsPortal();
    const original = portal.batches;
    // The server holds its answer back; when it comes, it is a real batch.
    portal.server.post(
      '/ta-mentions',
      async () => {
        await held;
        return ok({ batch: detailJson({ ...original[2], id: 99 }) }, {}, 201);
      },
      { idempotency: 'required' },
    );
    await open({ portal });
    await ready();
    await add('Test Person One');

    await fireEvent.press(screen.getByTestId('ta-log-save'));
    await fireEvent.press(screen.getByTestId('ta-log-save'));

    // Save is busy from the first press (the button says so, and ignores presses), and nothing is sent for the second.
    await waitFor(() => expect(screen.getByTestId('ta-log-save').props.accessibilityState).toMatchObject({ busy: true }));
    await waitFor(() => expect(posts(portal.server)).toHaveLength(1));
    release();
    expect(await screen.findByText('Posted to the staff feed.')).toBeTruthy();
    expect(posts(portal.server)).toHaveLength(1);
    expect(original).toHaveLength(3);
  });

  it('refuses an answer that holds no batch, instead of saying it was posted', async () => {
    const portal = taMentionsPortal();
    portal.server.post('/ta-mentions', () => ok({ batch: { id: 'new' } }, {}, 201), { idempotency: 'required' });
    const { app } = await open({ portal });
    await ready();
    await add('Test Person One');

    await fireEvent.press(screen.getByTestId('ta-log-save'));

    expect(await screen.findByText("CoraFlow couldn't read the answer. Check the batches before you save again.")).toBeTruthy();
    expect(screen.queryByText('Posted to the staff feed.')).toBeNull();
    expect(app.router?.replace).not.toHaveBeenCalled();
    // The form keeps what was typed.
    expect(listed()).toEqual([101]);
  });
});

describe('a refusal from the server', () => {
  it('shows the sentence under the row it is about, and keeps the form', async () => {
    const portal = taMentionsPortal();
    portal.server.post(
      '/ta-mentions',
      () => validationFailed({ 'entries.1.mention_count': ['The entries.1.mention count may not be greater than 999.'] }, 'Please check the form.'),
      { idempotency: 'required' },
    );
    const { app } = await open({ portal });
    await ready();
    // Two rows: Two has three mentions and is first, One is second. The server refuses the second row.
    await add('Test Person One');
    await add('Test Person Two');
    await fireEvent.press(more('Test Person Two'));
    await fireEvent.press(more('Test Person Two'));

    await fireEvent.press(screen.getByTestId('ta-log-save'));

    const refused = await screen.findByTestId('ta-log-row-error-101');
    expect(within(refused).getByText('The entries.1.mention count may not be greater than 999.')).toBeTruthy();
    expect(screen.queryByTestId('ta-log-row-error-102')).toBeNull();
    expect(listed()).toEqual([102, 101]);
    expect(app.router?.replace).not.toHaveBeenCalled();
    expect(portal.told).toEqual([]);
    expect(portal.batches).toHaveLength(3);
  });

  it('numbers the rows as it sends them, also when two rows have the same count and the screen shows another order', async () => {
    const portal = taMentionsPortal();
    portal.server.post(
      '/ta-mentions',
      () => validationFailed({ 'entries.0.mention_count': ['The entries.0.mention count must be at least 1.'] }, 'Please check the form.'),
      { idempotency: 'required' },
    );
    const { server } = await open({ portal });
    await ready();
    await add('Test Person One');
    await add('Test Person Two');
    // Two climbs to three and is first. Then One reaches three too and stays under Two: equal counts keep their place.
    await fireEvent.press(more('Test Person Two'));
    await fireEvent.press(more('Test Person Two'));
    await fireEvent.press(more('Test Person One'));
    await fireEvent.press(more('Test Person One'));
    expect(listed()).toEqual([102, 101]);

    await fireEvent.press(screen.getByTestId('ta-log-save'));

    // The body goes by count and, for equal counts, by the order the rows were added: One is entries.0, although Two is
    // the first row on screen. So the sentence lands under One.
    expect(posts(server)[0].body).toMatchObject({ entries: [{ employee_id: 101, mention_count: 3 }, { employee_id: 102, mention_count: 3 }] });
    expect(await screen.findByTestId('ta-log-row-error-101')).toBeTruthy();
    expect(within(screen.getByTestId('ta-log-row-error-101')).getByText('The entries.0.mention count must be at least 1.')).toBeTruthy();
    expect(screen.queryByTestId('ta-log-row-error-102')).toBeNull();
    expect(listed()).toEqual([102, 101]);
  });

  it('shows a sentence about a person nobody can find under that person', async () => {
    const portal = taMentionsPortal();
    portal.server.post(
      '/ta-mentions',
      () => validationFailed({ 'entries.0.employee_id': ['The selected employee id is invalid.'] }, 'Please check the form.'),
      { idempotency: 'required' },
    );
    await open({ portal });
    await ready();
    await add('Test Person One');

    await fireEvent.press(screen.getByTestId('ta-log-save'));

    expect(await screen.findByText('The selected employee id is invalid.')).toBeTruthy();
    expect(screen.getByTestId('ta-log-row-error-101')).toBeTruthy();
  });

  it('shows a sentence about the month under the month, and one about the label under the label', async () => {
    const portal = taMentionsPortal();
    portal.server.post(
      '/ta-mentions',
      () => validationFailed({ month: ['The month must be in the format Y-m.'], period_label: ['The period label may not be greater than 255 characters.'] }, 'Please check the form.'),
      { idempotency: 'required' },
    );
    await open({ portal });
    await ready();
    await add('Test Person One');

    await fireEvent.press(screen.getByTestId('ta-log-save'));

    expect(await screen.findByText('The month must be in the format Y-m.')).toBeTruthy();
    expect(screen.getByText('The period label may not be greater than 255 characters.')).toBeTruthy();
    // The field announces the sentence too, as its hint.
    expect(screen.getByTestId('ta-log-label').props.accessibilityHint).toBe('The period label may not be greater than 255 characters.');
  });

  it('shows a sentence about the whole list as a banner', async () => {
    const portal = taMentionsPortal();
    portal.server.post('/ta-mentions', () => validationFailed({ entries: [NO_ROWS] }, 'Please check the form.'), { idempotency: 'required' });
    await open({ portal });
    await ready();
    await add('Test Person One');

    await fireEvent.press(screen.getByTestId('ta-log-save'));

    expect(await screen.findByText(NO_ROWS)).toBeTruthy();
    expect(screen.getByTestId('ta-log-refused')).toBeTruthy();
    expect(listed()).toEqual([101]);
  });

  it('uses a new key for the next save, so an old refusal is not brought back for a form that was put right', async () => {
    const portal = taMentionsPortal();
    await open({ portal });
    await ready();
    await add('Test Person One');
    portal.server.post(
      '/ta-mentions',
      () => validationFailed({ 'entries.0.mention_count': ['The entries.0.mention count must be at least 1.'] }, 'Please check the form.'),
      { idempotency: 'required' },
    );
    await fireEvent.press(screen.getByTestId('ta-log-save'));
    await screen.findByText('The entries.0.mention count must be at least 1.');
    const refused = posts(portal.server)[0].idempotencyKey;

    // The person puts it right and saves again.
    portal.server.post('/ta-mentions', () => ok({ batch: { id: 'still not a batch' } }, {}, 201), { idempotency: 'required' });
    await fireEvent.press(screen.getByTestId('ta-log-save'));
    await screen.findByText("CoraFlow couldn't read the answer. Check the batches before you save again.");

    const sent = posts(portal.server);
    expect(sent).toHaveLength(2);
    expect(sent[1].idempotencyKey).not.toBe(refused);
    expect(sent[1].replayed).toBe(false);
  });
});

describe('sending a save again after its answer was lost', () => {
  it('sends the same save under the same key, so one feed post is made and the staff are told once', async () => {
    const portal = taMentionsPortal();
    const { app, server } = await open({ portal });
    await ready();
    await add('Test Person One');
    // The server made the batch, but its answer never reached the phone.
    server.dropResponse({ match: 'POST /ta-mentions' });

    await fireEvent.press(screen.getByTestId('ta-log-save'));
    expect(await screen.findByText(NO_ANSWER)).toBeTruthy();
    expect(screen.getByTestId('ta-log-refused')).toBeTruthy();
    // Nothing came back, so the form keeps its rows and Save is there to press again.
    expect(listed()).toEqual([101]);
    expect(app.router?.replace).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('ta-log-save'));

    expect(await screen.findByText('Posted to the staff feed.')).toBeTruthy();
    const sent = posts(server);
    expect(sent).toHaveLength(2);
    expect(sent[1].idempotencyKey).toBe(sent[0].idempotencyKey);
    expect(sent.map((request) => request.replayed)).toEqual([false, true]);
    // The route ran once: one batch, one feed post.
    expect(server.applied('POST /ta-mentions')).toHaveLength(1);
    expect(portal.told).toEqual(['feed post']);
    expect(app.router?.replace).toHaveBeenCalledWith('/m/ta_mentions/batches/4');
  });

  it('sends a changed form under a new key', async () => {
    const portal = taMentionsPortal();
    const { server } = await open({ portal });
    await ready();
    await add('Test Person One');
    server.dropResponse({ match: 'POST /ta-mentions' });
    await fireEvent.press(screen.getByTestId('ta-log-save'));
    await screen.findByText(NO_ANSWER);
    const lost = posts(server)[0].idempotencyKey;

    await fireEvent.press(more('Test Person One'));
    await fireEvent.press(screen.getByTestId('ta-log-save'));

    expect(await screen.findByText('Posted to the staff feed.')).toBeTruthy();
    const sent = posts(server);
    expect(sent[1].idempotencyKey).not.toBe(lost);
    expect(sent[1].body).toMatchObject({ entries: [{ employee_id: 101, mention_count: 2 }] });
  });
});

describe('the recent batches', () => {
  it('lists the five newest under the form, newest first, with who logged them and how many mentions', async () => {
    await open();
    await screen.findByTestId('ta-log-recent-3');

    const first = screen.getByTestId('ta-log-recent-3');
    expect(within(first).getByText('November 2026')).toBeTruthy();
    expect(within(first).getByText('Nov 21 - Dec 20, 2026 · Logged by Test Admin')).toBeTruthy();
    expect(within(first).getByText('3 people · 10 mentions')).toBeTruthy();
    // The batch of October has no label: its month stands in, and it was logged by the HOD.
    const last = screen.getByTestId('ta-log-recent-1');
    expect(within(last).getByText('Logged by Test Hod')).toBeTruthy();
    expect(within(last).getByText('3 people · 8 mentions')).toBeTruthy();
    expect(screen.getByText('Recent batches')).toBeTruthy();
  });

  it('lists at most five, however many there are: the five newest by the day they were logged', async () => {
    const portal = taMentionsPortal();
    // Five more, logged after the seeds, with ids that do not follow their dates (14 is the oldest of them).
    [24, 26, 28, 25, 20].forEach((day, index) => {
      portal.batches.push({ ...portal.batches[0], id: 10 + index, created_at: `2026-11-${day}T08:00:00+05:00` });
    });
    await open({ portal });

    // The five newest by the day they were logged: the 28th, the 26th, the 25th, the 24th, then the seed of the 23rd.
    await screen.findByTestId('ta-log-recent-12');
    expect(screen.getAllByTestId(/^ta-log-recent-\d+$/).map((row) => row.props.testID)).toEqual([
      'ta-log-recent-12',
      'ta-log-recent-11',
      'ta-log-recent-13',
      'ta-log-recent-10',
      'ta-log-recent-3',
    ]);
    expect(screen.queryByTestId('ta-log-recent-14')).toBeNull();
  });

  it('opens a batch', async () => {
    const { app } = await open();
    await screen.findByTestId('ta-log-recent-2');

    await fireEvent.press(screen.getByTestId('ta-log-recent-2'));

    expect(app.router?.push).toHaveBeenCalledWith('/m/ta_mentions/batches/2');
  });

  it('shows the batch a save just made at the top of the recent batches', async () => {
    const portal = taMentionsPortal();
    await open({ portal });
    await screen.findByTestId('ta-log-recent-3');
    await add('Test Person One');

    await fireEvent.press(screen.getByTestId('ta-log-save'));
    await screen.findByText('Posted to the staff feed.');

    // The new batch is the newest one; the list is read again from the server, so it holds all four.
    await waitFor(() =>
      expect(screen.getAllByTestId(/^ta-log-recent-\d+$/).map((row) => row.props.testID)).toEqual([
        'ta-log-recent-4',
        'ta-log-recent-3',
        'ta-log-recent-2',
        'ta-log-recent-1',
      ]),
    );
  });
});

describe('the ways to the other screens', () => {
  it('opens all the batches and My mentions', async () => {
    const { app } = await open();
    await ready();

    await fireEvent.press(screen.getByRole('button', { name: 'Batches' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/ta_mentions/batches');
    await fireEvent.press(screen.getByRole('button', { name: 'My mentions' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/ta_mentions/mine');
  });

  it('leaves through Back', async () => {
    const { app } = await open();
    await ready();

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(app.router?.back).toHaveBeenCalled();
  });

  it('goes to the Home tab when nothing is under this screen (a link or a push opened it)', async () => {
    canGoBack.mockReturnValue(false);
    const { app } = await open();
    await ready();

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(app.router?.back).not.toHaveBeenCalled();
    expect(app.router?.replace).toHaveBeenCalledWith('/(tabs)/home');
  });
});

describe('a person who may not log', () => {
  it('is sent to My mentions, and nothing of the form is asked for', async () => {
    const { app, server } = await open({ caps: ['ta_mentions.access'] });

    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/ta_mentions/mine'));
    expect(screen.queryByTestId('ta-log-save')).toBeNull();
    expect(server.requests('GET /ta-mentions')).toHaveLength(0);
    expect(posts(server)).toHaveLength(0);
  });

  it('is sent there with no capabilities at all', async () => {
    const { app, server } = await open({ caps: [] });

    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/ta_mentions/mine'));
    expect(server.requests('GET /ta-mentions')).toHaveLength(0);
  });

  it('keeps somebody who may log on the form, and sends them nowhere', async () => {
    const { app, server } = await open();
    await ready();

    expect(server.requests('GET /ta-mentions').length).toBeGreaterThan(0);
    expect(app.router?.replace).not.toHaveBeenCalled();
    expect(screen.getByTestId('ta-log-save')).toBeTruthy();
  });
});

describe('without a connection', () => {
  it('keeps the form, says mentions cannot be logged, and switches off Save and Add person', async () => {
    const { app, server } = await open();
    await ready();
    await add('Test Person One');
    await app.setOnline(false);

    expect(await screen.findByText("Offline · mentions can't be logged")).toBeTruthy();
    expect(listed()).toEqual([101]);
    expect(screen.getByTestId('ta-log-save').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('ta-log-add').props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(screen.getByTestId('ta-log-save'));
    expect(posts(server)).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(screen.getByTestId('ta-log-save').props.accessibilityState).toMatchObject({ disabled: false }));
  });

  it('says the form cannot be loaded when the phone is offline from the start and nothing is saved', async () => {
    const { server } = await open({ offline: true });

    expect(await screen.findByTestId('ta-log-offline', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByTestId('ta-log-save')).toBeNull();
    expect(posts(server)).toHaveLength(0);
  });
});

describe('the states of the screen', () => {
  it('shows a skeleton with the footprint of the form while the first answer is on its way', async () => {
    const portal = taMentionsPortal();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    portal.server.get('/ta-mentions', async () => {
      await held;
      return ok({ default_month: '2026-11', recent: [] });
    });
    await open({ portal });

    expect(await screen.findByTestId('ta-log-loading')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeTruthy();
    expect(screen.queryByTestId('ta-log-save')).toBeNull();
    release();
    await ready();
    expect(screen.queryByTestId('ta-log-loading')).toBeNull();
  });

  it('shows an error with "Try again" that loads the form when it is pressed', async () => {
    const portal = taMentionsPortal();
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /ta-mentions', times: 5 });
    await open({ portal });

    expect(await screen.findByTestId('ta-log-error', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("Couldn't load the log form")).toBeTruthy();
    portal.server.clearFailures();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await ready();
  });

  it('shows the forbidden state when the server refuses a person the app thought may log', async () => {
    const portal = taMentionsPortal();
    portal.server.get('/ta-mentions', forbidden());
    await open({ portal });

    expect(await screen.findByTestId('ta-log-forbidden', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(screen.queryByTestId('ta-log-error')).toBeNull();
    expect(screen.queryByTestId('ta-log-save')).toBeNull();
  });
});
