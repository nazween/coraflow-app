import { AccessibilityInfo } from 'react-native';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, createTestQueryClient, renderWithApp, type FakeServer } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { SWATCHES } from '../colors';
import { monthKey } from '../keys';
import manifest from '../module';
import { resetOutboxState } from '../outbox';
import { EntryFormScreen, OFFLINE_FOOTNOTE } from '../screens/EntryFormScreen';
import { pinToday, unpinToday } from '../testing/clock';
import { MANAGE_CAPS, READ_CAPS, entry, installCalendarRoutes } from '../testing/fixtures';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  pinToday();
  resetNetMonitor();
  resetOutboxState();
  resetToasts();
  // A test renderer has no native views, so findNodeHandle finds nothing: give any view a handle, as the datetime tests do.
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  unpinToday();
});

const manifests = [manifest];
const creates = (server: FakeServer) => server.requests('POST /calendar');
const updates = (server: FakeServer) => server.requests('PATCH /calendar/:id');

interface Options {
  caps?: string[];
  session?: 'hrHod' | 'employee';
  id?: string;
  date?: string;
  intent?: 'create' | 'edit';
  /** A query client of the test's own, for example with a month already cached. */
  client?: ReturnType<typeof createTestQueryClient>;
}

async function openForm(server: FakeServer, { caps = MANAGE_CAPS, session = 'hrHod', id, date, intent, client }: Options = {}) {
  return renderWithApp(<EntryFormScreen id={id} date={date} intent={intent ?? (id === undefined ? 'create' : 'edit')} />, {
    session,
    caps,
    server,
    manifests,
    client,
  });
}

const type = (testID: string, text: string) => fireEvent.changeText(screen.getByTestId(testID), text);
const submit = (label = 'Add entry') => fireEvent.press(screen.getByRole('button', { name: label }));
const fillWords = async () => {
  await type('calendar-title', '  Test Staff Party  ');
  await type('calendar-location', 'Test Hall');
  await type('calendar-description-input', 'Food and music for everyone.');
};
const closed = (app: Awaited<ReturnType<typeof openForm>>) =>
  (app.router?.back as jest.Mock).mock.calls.length + (app.router?.replace as jest.Mock).mock.calls.length;

/** Opens a date-and-time field, presses a day of its month grid and Done. */
async function pickDay(boxTestId: string, ymd: string) {
  await fireEvent.press(screen.getByTestId(boxTestId));
  await fireEvent.press(await screen.findByTestId(`month-grid-day-${ymd}`));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByTestId('datetime-field-sheet')).toBeNull());
}

describe('a new entry', () => {
  it('starts on the day it was opened for, 09:00 to 10:00, in the default blue', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    expect(await screen.findByTestId('calendar-title')).toBeTruthy();
    expect(screen.getByTestId('calendar-starts-box').props.accessibilityLabel).toBe('Starts, Wed 25 Nov 2026, 09:00');
    expect(screen.getByTestId('calendar-ends-box').props.accessibilityLabel).toBe('Ends, Wed 25 Nov 2026, 10:00');
    expect(screen.getByRole('radio', { name: 'Blue', checked: true })).toBeTruthy();
  });

  it('starts today when the date it was opened with is not a day', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server);
    await openForm(server, { date: 'tomorrow' });
    expect(await screen.findByTestId('calendar-starts-box')).toBeTruthy();
    expect(screen.getByTestId('calendar-starts-box').props.accessibilityLabel).toBe('Starts, Sun 22 Nov 2026, 09:00');
  });

  it('asks for a title, a description and a place, and sends nothing until there are all three', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    await screen.findByTestId('calendar-title');
    await submit();
    expect(await screen.findByText('Enter a title.')).toBeTruthy();
    expect(screen.getByText('Enter a description.')).toBeTruthy();
    expect(screen.getByText('Enter a place.')).toBeTruthy();
    expect(creates(server)).toHaveLength(0);
  });

  it('keeps the three texts to 255 characters', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    await fillWords();
    await type('calendar-title', 'a'.repeat(256));
    await submit();
    expect(await screen.findByText('Keep the title to 255 characters.')).toBeTruthy();
    expect(creates(server)).toHaveLength(0);
  });

  it('sends the whole entry with a key, shows it at once and closes the form', async () => {
    const server = createFakeServer();
    const state = installCalendarRoutes(server);
    const app = await openForm(server, { date: '2026-11-25' });
    await fillWords();
    await submit();

    await waitFor(() => expect(server.applied('POST /calendar')).toHaveLength(1));
    expect(creates(server)[0].body).toEqual({
      title: 'Test Staff Party',
      description: 'Food and music for everyone.',
      location: 'Test Hall',
      starts_at: '2026-11-25T09:00:00+05:00',
      ends_at: '2026-11-25T10:00:00+05:00',
      color: '#3788d8',
    });
    expect(creates(server)[0].idempotencyKey).toBeTruthy();
    expect(state.entries).toHaveLength(1);
    expect(closed(app)).toBeGreaterThan(0);
  });

  it('says under the form that a save will wait on the phone while there is no connection', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server);
    const app = await openForm(server, { date: '2026-11-25' });
    await screen.findByTestId('calendar-title');
    expect(screen.queryByText(OFFLINE_FOOTNOTE)).toBeNull();
    await app.setOnline(false);
    expect(await screen.findByText(OFFLINE_FOOTNOTE)).toBeTruthy();
  });

  it('sends the colour that was chosen', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    await fillWords();
    await fireEvent.press(screen.getByRole('radio', { name: 'Red' }));
    await submit();
    await waitFor(() => expect(server.applied('POST /calendar')).toHaveLength(1));
    expect((creates(server)[0].body as { color: string }).color).toBe('#d1403f');
  });
});

/** Whether a swatch's dot holds the check mark. The dot is hidden from a screen reader (the chip says it), so the query asks for it. */
const hasCheck = (name: string) =>
  within(screen.getByTestId(`calendar-color-${name}-dot`, { hidden: true })).queryByTestId('icon-check', { hidden: true }) !== null;

describe('the colours', () => {
  it('are eight swatches, each read by its name, with a check mark on the chosen one only', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    await screen.findByTestId('calendar-colors');

    expect(screen.getByTestId('calendar-colors').props).toMatchObject({ accessibilityRole: 'radiogroup', accessibilityLabel: 'Colour' });
    for (const swatch of SWATCHES) expect(screen.getByRole('radio', { name: swatch.name })).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(8);
    // Blue is chosen at first: it alone is checked, and it alone has a check mark.
    expect(screen.getByRole('radio', { name: 'Blue', checked: true })).toBeTruthy();
    expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(1);
    expect(hasCheck('blue')).toBe(true);
    expect(hasCheck('red')).toBe(false);

    // Choosing another moves both the state and the mark.
    await fireEvent.press(screen.getByRole('radio', { name: 'Purple' }));
    expect(screen.getByRole('radio', { name: 'Purple', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Blue', checked: false })).toBeTruthy();
    expect(hasCheck('purple')).toBe(true);
    expect(hasCheck('blue')).toBe(false);
  });

  it('keep a colour the website stored that is not one of the eight, as a ninth chip', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-25', '09:00', '10:00', { color: '#123456' })]);
    await openForm(server, { id: '101' });
    await screen.findByTestId('calendar-colors');
    expect(screen.getAllByRole('radio')).toHaveLength(9);
    expect(screen.getByRole('radio', { name: 'Current colour', checked: true })).toBeTruthy();
  });
});

describe('when it starts and when it ends', () => {
  it('moves the end with the start, so the end is never before it', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    await screen.findByTestId('calendar-starts-box');
    await pickDay('calendar-starts-box', '2026-11-27');
    expect(screen.getByTestId('calendar-starts-box').props.accessibilityLabel).toBe('Starts, Fri 27 Nov 2026, 09:00');
    expect(screen.getByTestId('calendar-ends-box').props.accessibilityLabel).toBe('Ends, Fri 27 Nov 2026, 10:00');
  });

  it('does not let the end be chosen on a day before the start', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    await screen.findByTestId('calendar-ends-box');
    await fireEvent.press(screen.getByTestId('calendar-ends-box'));
    const before = await screen.findByTestId('month-grid-day-2026-11-24');
    expect(before.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('month-grid-day-2026-11-26').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('lets the end move to a later day', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    await fillWords();
    await pickDay('calendar-ends-box', '2026-11-26');
    await submit();
    await waitFor(() => expect(server.applied('POST /calendar')).toHaveLength(1));
    expect(creates(server)[0].body).toMatchObject({ starts_at: '2026-11-25T09:00:00+05:00', ends_at: '2026-11-26T10:00:00+05:00' });
  });
});

describe('editing an entry', () => {
  const stored = () => [entry(1, '2026-11-25', '18:00', '21:00', { title: 'Test Staff Party', description: 'Food and music.', location: 'Test Hall', color: '#2f8f4e' })];

  it('starts from the entry, even when no month is cached yet (a link opened it)', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, stored());
    await openForm(server, { id: '101' });
    expect((await screen.findByTestId('calendar-title')).props.value).toBe('Test Staff Party');
    expect(screen.getByTestId('calendar-location').props.value).toBe('Test Hall');
    expect(screen.getByTestId('calendar-description-input').props.value).toBe('Food and music.');
    expect(screen.getByTestId('calendar-starts-box').props.accessibilityLabel).toBe('Starts, Wed 25 Nov 2026, 18:00');
    expect(screen.getByTestId('calendar-ends-box').props.accessibilityLabel).toBe('Ends, Wed 25 Nov 2026, 21:00');
    expect(screen.getByRole('radio', { name: 'Green', checked: true })).toBeTruthy();
  });

  it('sends only the fields that were changed', async () => {
    const server = createFakeServer();
    const state = installCalendarRoutes(server, stored());
    const app = await openForm(server, { id: '101' });
    await screen.findByTestId('calendar-title');
    await type('calendar-title', 'Test Staff Night');
    await fireEvent.press(screen.getByRole('radio', { name: 'Orange' }));
    await submit('Save changes');

    await waitFor(() => expect(server.applied('PATCH /calendar/:id')).toHaveLength(1));
    expect(updates(server)[0].path).toBe('/calendar/101');
    expect(updates(server)[0].body).toEqual({ title: 'Test Staff Night', color: '#d9622b' });
    expect(updates(server)[0].idempotencyKey).toBeTruthy();
    expect(state.entries[0]).toMatchObject({ title: 'Test Staff Night', color: '#d9622b', location: 'Test Hall' });
    expect(closed(app)).toBeGreaterThan(0);
  });

  it('lets a change through on an entry the website left without a description, and does not send the blank one', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-25', '18:00', '21:00', { title: 'Test Staff Party', description: '' })]);
    await openForm(server, { id: '101' });
    await screen.findByTestId('calendar-title');
    await type('calendar-title', 'Test Staff Night');
    await submit('Save changes');
    await waitFor(() => expect(server.applied('PATCH /calendar/:id')).toHaveLength(1));
    expect(updates(server)[0].body).toEqual({ title: 'Test Staff Night' });
  });

  it('sends nothing when nothing was changed, and closes', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, stored());
    const app = await openForm(server, { id: '101' });
    await screen.findByTestId('calendar-title');
    await submit('Save changes');
    await waitFor(() => expect(closed(app)).toBeGreaterThan(0));
    expect(updates(server)).toHaveLength(0);
  });

  it('asks before deleting, and sends one delete with a key when the person confirms', async () => {
    const server = createFakeServer();
    const state = installCalendarRoutes(server, stored());
    const app = await openForm(server, { id: '101' });
    await screen.findByTestId('calendar-title');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete this entry?')).toBeTruthy();
    expect(server.requests('DELETE /calendar/:id')).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Delete entry' }));
    await waitFor(() => expect(server.applied('DELETE /calendar/:id')).toHaveLength(1));
    expect(server.requests('DELETE /calendar/:id')[0].idempotencyKey).toBeTruthy();
    expect(state.entries).toHaveLength(0);
    await waitFor(() => expect(closed(app)).toBeGreaterThan(0));
  });

  it('does not delete when the person cancels', async () => {
    const server = createFakeServer();
    const state = installCalendarRoutes(server, stored());
    await openForm(server, { id: '101' });
    await screen.findByTestId('calendar-title');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Delete this entry?')).toBeNull());
    expect(server.requests('DELETE /calendar/:id')).toHaveLength(0);
    expect(state.entries).toHaveLength(1);
  });

  /** The requests for the server's default range (no from and to): the read a form makes when no cached month has the entry. */
  const aroundReads = (server: FakeServer) => server.requests('GET /calendar').filter((request) => request.query.from === undefined);
  /** A query client that already holds November, as when the form is opened from the calendar screen. */
  const withNovember = () => {
    const client = createTestQueryClient();
    client.setQueryData(monthKey('2026-11'), { data: stored(), meta: {} });
    return client;
  };

  it('keeps the form while it closes after a delete opened from a cached month, and reads nothing more', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, stored());
    await openForm(server, { id: '101', client: withNovember() });
    await screen.findByTestId('calendar-title');
    await type('calendar-title', 'Test Typed Words');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete entry' }));
    await waitFor(() => expect(server.applied('DELETE /calendar/:id')).toHaveLength(1));
    expect(await screen.findByText('Entry deleted')).toBeTruthy();
    expect(aroundReads(server)).toHaveLength(0);
    expect(screen.queryByTestId('calendar-form-not-found')).toBeNull();
    expect(screen.queryByTestId('calendar-form-skeleton')).toBeNull();
    // The same form, not a fresh one: what was typed is still there.
    expect(screen.getByTestId('calendar-title').props.value).toBe('Test Typed Words');
  });

  it('keeps the form while it closes after a delete opened by a link', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, stored());
    await openForm(server, { id: '101' });
    await screen.findByTestId('calendar-title');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete entry' }));
    await waitFor(() => expect(server.applied('DELETE /calendar/:id')).toHaveLength(1));
    expect(await screen.findByText('Entry deleted')).toBeTruthy();
    // The one read that found the entry, and no other.
    expect(aroundReads(server)).toHaveLength(1);
    expect(screen.queryByTestId('calendar-form-not-found')).toBeNull();
    expect(screen.queryByTestId('calendar-form-skeleton')).toBeNull();
    expect(screen.getByTestId('calendar-title')).toBeTruthy();
  });

  it('keeps the form while it closes after an edit moves the entry out of every cached month, and reads nothing more', async () => {
    const server = createFakeServer();
    const state = installCalendarRoutes(server, stored());
    await openForm(server, { id: '101', client: withNovember() });
    await screen.findByTestId('calendar-title');
    await fireEvent.press(screen.getByTestId('calendar-starts-box'));
    await fireEvent.press(await screen.findByTestId('month-grid-next'));
    await fireEvent.press(screen.getByTestId('month-grid-next'));
    await fireEvent.press(await screen.findByTestId('month-grid-day-2027-01-13'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('datetime-field-sheet')).toBeNull());
    await submit('Save changes');

    await waitFor(() => expect(server.applied('PATCH /calendar/:id')).toHaveLength(1));
    expect(state.entries[0].starts_at).toBe('2027-01-13T18:00:00+05:00');
    expect(aroundReads(server)).toHaveLength(0);
    expect(screen.queryByTestId('calendar-form-not-found')).toBeNull();
    expect(screen.queryByTestId('calendar-form-skeleton')).toBeNull();
    expect(screen.getByTestId('calendar-title')).toBeTruthy();
  });

  it("says it can't find an entry that does not exist, and one whose id is not a number", async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, stored());
    await openForm(server, { id: '999' });
    expect(await screen.findByTestId('calendar-form-not-found')).toBeTruthy();
    expect(screen.getByText("We can't find that entry")).toBeTruthy();
  });

  it('says the same for an id that is not a number, without asking the server', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, stored());
    await openForm(server, { id: 'abc', intent: 'edit' });
    expect(await screen.findByTestId('calendar-form-not-found')).toBeTruthy();
    expect(server.requests('GET /calendar')).toHaveLength(0);
  });
});

describe('who may open the form', () => {
  it('shows the "no access" card to an Employee, on a new entry and on an edit, and asks for nothing', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-25')], { manage: false });
    await openForm(server, { caps: READ_CAPS, session: 'employee' });
    expect(await screen.findByTestId('calendar-form-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('calendar-title')).toBeNull();
    expect(server.requests('GET /calendar')).toHaveLength(0);
  });

  it('shows the same card on an edit when the record says the person may not manage it', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-25')], { manage: false });
    await openForm(server, { caps: MANAGE_CAPS, id: '101' });
    expect(await screen.findByTestId('calendar-form-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('calendar-title')).toBeNull();
  });
});
