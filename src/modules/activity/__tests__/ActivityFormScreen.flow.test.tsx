import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createQueryClient } from '@/lib/query';
import { apiError, createFakeServer, renderWithApp, validationFailed, type FakeServer } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { activityDetailKey } from '../keys';
import manifest from '../module';
import { resetOutboxState } from '../outbox';
import { ActivityFormScreen } from '../screens/ActivityFormScreen';
import { pinToday, unpinToday } from '../testing/clock';
import { MANAGE_CAPS, READ_CAPS, allDay, installActivityRoutes, timed } from '../testing/fixtures';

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
const creates = (server: FakeServer) => server.requests('POST /activities');
const updates = (server: FakeServer) => server.requests('PATCH /activities/:id');

interface Options {
  client?: ReturnType<typeof createQueryClient>;
  caps?: string[];
  session?: 'hod' | 'employee';
  id?: string;
  date?: string;
  intent?: 'create' | 'edit';
}

async function openForm(server: FakeServer, { caps = MANAGE_CAPS, session = 'hod', id, date, intent, client }: Options = {}) {
  return renderWithApp(<ActivityFormScreen id={id} date={date} intent={intent ?? (id === undefined ? 'create' : 'edit')} />, {
    session,
    caps,
    server,
    manifests,
    client,
  });
}

const type = (testID: string, text: string) => fireEvent.changeText(screen.getByTestId(testID), text);
const submit = (label = 'Add activity') => fireEvent.press(screen.getByRole('button', { name: label }));

/** Opens a time field, types the time in the two boxes and presses Done. */
async function typeTime(boxTestId: string, hh: string, mm: string) {
  await fireEvent.press(screen.getByTestId(boxTestId));
  await fireEvent.press(await screen.findByRole('button', { name: 'Type it' }));
  await fireEvent.changeText(screen.getByLabelText('Hour'), hh);
  await fireEvent.changeText(screen.getByLabelText('Minute'), mm);
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByTestId('time-field-sheet')).toBeNull());
}

async function pickDay(ymd: string) {
  await fireEvent.press(screen.getByTestId('activity-date-box'));
  await fireEvent.press(await screen.findByTestId(`month-grid-day-${ymd}`));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByTestId('date-field-sheet')).toBeNull());
}

describe('a new activity', () => {
  it('starts on the day it was opened for, as a timed activity with no times typed', async () => {
    const server = createFakeServer();
    installActivityRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    expect(await screen.findByTestId('activity-title')).toBeTruthy();
    expect(screen.getByTestId('activity-date-box').props.accessibilityLabel).toBe('Day, Wed 25 Nov 2026');
    expect(screen.getByRole('switch', { name: 'All day' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByRole('switch', { name: 'Track attendance' }).props.accessibilityState).toMatchObject({ checked: false });
    // Both time fields show while the activity is not all day.
    expect(screen.getByTestId('activity-start-time-box')).toBeTruthy();
    expect(screen.getByTestId('activity-end-time-box')).toBeTruthy();
  });

  it('starts today when the date it was opened with is not a day', async () => {
    const server = createFakeServer();
    installActivityRoutes(server);
    await openForm(server, { date: 'tomorrow' });
    expect(await screen.findByTestId('activity-date-box')).toBeTruthy();
    expect(screen.getByTestId('activity-date-box').props.accessibilityLabel).toBe('Day, Sun 22 Nov 2026');
  });

  it('asks for a title and sends nothing until there is one', async () => {
    const server = createFakeServer();
    installActivityRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    await screen.findByTestId('activity-title');
    await submit();
    expect(await screen.findByText('Enter a title.')).toBeTruthy();
    expect(creates(server)).toHaveLength(0);
  });

  it('sends a timed activity with the start at 09:00 when it was left empty, and no end', async () => {
    const server = createFakeServer();
    const state = installActivityRoutes(server);
    const app = await openForm(server, { date: '2026-11-25' });
    await type('activity-title', '  Test Yoga  ');
    await submit();

    await waitFor(() => expect(server.applied('POST /activities')).toHaveLength(1));
    expect(creates(server)[0].body).toEqual({ title: 'Test Yoga', date: '2026-11-25', is_all_day: false, start_time: '09:00', track_attendance: false });
    expect(creates(server)[0].idempotencyKey).toBeTruthy();
    expect(state.activities[0]).toMatchObject({ start_at: '2026-11-25T09:00:00+05:00', end_at: null });
    // The form closes.
    const router = app.router;
    expect((router?.back as jest.Mock).mock.calls.length + (router?.replace as jest.Mock).mock.calls.length).toBeGreaterThan(0);
  });

  it('sends the times, the place, the notes and "Track attendance" when they are filled in', async () => {
    const server = createFakeServer();
    installActivityRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    await type('activity-title', 'Test Quiz');
    await type('activity-location', 'Test Hall');
    await type('activity-description-input', 'Teams of four.');
    await typeTime('activity-start-time-box', '18', '30');
    await typeTime('activity-end-time-box', '20', '00');
    await fireEvent.press(screen.getByRole('switch', { name: 'Track attendance' }));
    await submit();

    await waitFor(() => expect(server.applied('POST /activities')).toHaveLength(1));
    expect(creates(server)[0].body).toEqual({
      title: 'Test Quiz',
      date: '2026-11-25',
      is_all_day: false,
      start_time: '18:30',
      end_time: '20:00',
      location: 'Test Hall',
      description: 'Teams of four.',
      track_attendance: true,
    });
  });

  it('hides the two time fields for an all-day activity and sends no times', async () => {
    const server = createFakeServer();
    installActivityRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    await type('activity-title', 'Test Clean-up Day');
    await typeTime('activity-start-time-box', '07', '00');
    await fireEvent.press(screen.getByRole('switch', { name: 'All day' }));

    expect(screen.queryByTestId('activity-start-time-box')).toBeNull();
    expect(screen.queryByTestId('activity-end-time-box')).toBeNull();
    await submit();

    await waitFor(() => expect(server.applied('POST /activities')).toHaveLength(1));
    expect(creates(server)[0].body).toEqual({ title: 'Test Clean-up Day', date: '2026-11-25', is_all_day: true, track_attendance: false });
  });

  it('brings the time fields back, with what was typed, when "All day" is turned off again', async () => {
    const server = createFakeServer();
    installActivityRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    await typeTime('activity-start-time-box', '07', '15');
    await fireEvent.press(screen.getByRole('switch', { name: 'All day' }));
    await fireEvent.press(screen.getByRole('switch', { name: 'All day' }));
    expect(screen.getByTestId('activity-start-time-box').props.accessibilityLabel).toContain('07:15');
  });

  it('does not let the end be before the start: the end picker refuses an earlier time and "Done" stays off', async () => {
    const server = createFakeServer();
    installActivityRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    await typeTime('activity-start-time-box', '10', '00');

    await fireEvent.press(screen.getByTestId('activity-end-time-box'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Type it' }));
    await fireEvent.changeText(screen.getByLabelText('Hour'), '09');
    await fireEvent.changeText(screen.getByLabelText('Minute'), '30');
    expect(await screen.findByText('Not before 10:00.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Done' }).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('keeps a day the person chose with the date field', async () => {
    const server = createFakeServer();
    installActivityRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    await type('activity-title', 'Test Movie');
    await pickDay('2026-11-28');
    await submit();
    await waitFor(() => expect(server.applied('POST /activities')).toHaveLength(1));
    expect(creates(server)[0].body).toMatchObject({ date: '2026-11-28' });
  });

  it('is sent once even when the button is pressed twice', async () => {
    const server = createFakeServer();
    installActivityRoutes(server);
    await openForm(server, { date: '2026-11-25' });
    await type('activity-title', 'Test Yoga');
    await submit();
    await submit();
    await waitFor(() => expect(server.applied('POST /activities')).toHaveLength(1));
    expect(creates(server)).toHaveLength(1);
  });

  it('works with no connection: the write waits in the outbox and is sent once when the phone is back online', async () => {
    const server = createFakeServer();
    const state = installActivityRoutes(server);
    const app = await openForm(server, { date: '2026-11-25' });
    await app.setOnline(false);
    await type('activity-title', 'Test Yoga');
    await submit();
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(1));
    expect(creates(server)).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /activities')).toHaveLength(1));
    expect(state.activities).toHaveLength(1);
  });

  it('shows a refusal of the server as a toast with its sentence', async () => {
    const server = createFakeServer();
    installActivityRoutes(server);
    server.failNext(validationFailed({ title: ['That title is not allowed.'] }), { match: 'POST /activities' });
    await openForm(server, { date: '2026-11-25' });
    await type('activity-title', 'Test Yoga');
    await submit();
    expect(await screen.findByText('That title is not allowed.')).toBeTruthy();
  });

  it('is not for a person who may not manage', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [], { manage: false });
    await openForm(server, { caps: READ_CAPS, session: 'employee' });
    expect(await screen.findByTestId('activity-form-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('activity-title')).toBeNull();
  });
});

describe('editing an activity', () => {
  it('starts from the activity as the server has it', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [
      timed(1, '2026-11-24', '09:30', '11:00', { title: 'Test Yoga', location: 'Test Beach', description: 'Bring a mat.', track_attendance: true }),
    ]);
    await openForm(server, { id: '101' });
    expect((await screen.findByTestId('activity-title')).props.value).toBe('Test Yoga');
    expect(screen.getByTestId('activity-location').props.value).toBe('Test Beach');
    expect(screen.getByTestId('activity-description-input').props.value).toBe('Bring a mat.');
    expect(screen.getByTestId('activity-date-box').props.accessibilityLabel).toBe('Day, Tue 24 Nov 2026');
    expect(screen.getByTestId('activity-start-time-box').props.accessibilityLabel).toContain('09:30');
    expect(screen.getByTestId('activity-end-time-box').props.accessibilityLabel).toContain('11:00');
    expect(screen.getByRole('switch', { name: 'Track attendance' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
  });

  it('starts from a fresh read, not from an older copy kept on the phone', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24', '09:30', '11:00', { title: 'Test Yoga' })]);
    // The phone still holds the activity as it was before another manager renamed it.
    const client = createQueryClient();
    client.setQueryData(activityDetailKey(101), { data: timed(1, '2026-11-24', '09:30', '11:00', { title: 'Test Old Title' }), meta: {} });
    await openForm(server, { id: '101', client });
    await waitFor(() => expect(screen.getByTestId('activity-title').props.value).toBe('Test Yoga'));
    expect(screen.queryByDisplayValue('Test Old Title')).toBeNull();
    expect(server.requests('GET /activities/:id')).toHaveLength(1);
  });

  it('starts from the copy on the phone when the read fails, and queues the save while offline', async () => {
    const server = createFakeServer();
    const state = installActivityRoutes(server, [timed(1, '2026-11-24', '09:30', '11:00', { title: 'Test Yoga' })]);
    server.failNext(apiError('bad_request', 'Something went wrong on our side.', 400), { match: 'GET /activities/:id' });
    const client = createQueryClient();
    client.setQueryData(activityDetailKey(101), { data: timed(1, '2026-11-24', '09:30', '11:00', { title: 'Test Cached Title' }), meta: {} });
    const app = await openForm(server, { id: '101', client });
    expect((await screen.findByTestId('activity-title')).props.value).toBe('Test Cached Title');

    await app.setOnline(false);
    await type('activity-title', 'Test Edited Offline');
    await submit('Save changes');
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(1));
    expect(updates(server)).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('PATCH /activities/:id')).toHaveLength(1));
    expect(state.activities[0].title).toBe('Test Edited Offline');
  });

  it('sends the whole form to PATCH and shows the change at once', async () => {
    const server = createFakeServer();
    const state = installActivityRoutes(server, [timed(1, '2026-11-24', '09:30', '11:00', { title: 'Test Yoga' })]);
    await openForm(server, { id: '101' });
    await screen.findByTestId('activity-title');
    await type('activity-title', 'Test Yoga Deluxe');
    await type('activity-location', 'Test Beach');
    await submit('Save changes');

    await waitFor(() => expect(server.applied('PATCH /activities/:id')).toHaveLength(1));
    expect(updates(server)[0].path).toBe('/activities/101');
    expect(updates(server)[0].body).toEqual({
      title: 'Test Yoga Deluxe',
      date: '2026-11-24',
      is_all_day: false,
      start_time: '09:30',
      end_time: '11:00',
      location: 'Test Beach',
      track_attendance: false,
    });
    expect(state.activities[0]).toMatchObject({ title: 'Test Yoga Deluxe', location: 'Test Beach' });
  });

  it('changes a timed activity into an all-day one', async () => {
    const server = createFakeServer();
    const state = installActivityRoutes(server, [timed(1, '2026-11-24', '09:30', '11:00')]);
    await openForm(server, { id: '101' });
    await screen.findByTestId('activity-title');
    await fireEvent.press(screen.getByRole('switch', { name: 'All day' }));
    await submit('Save changes');
    await waitFor(() => expect(server.applied('PATCH /activities/:id')).toHaveLength(1));
    expect(updates(server)[0].body).not.toHaveProperty('start_time');
    expect(state.activities[0]).toMatchObject({ is_all_day: true, start_at: '2026-11-24T00:00:00+05:00', end_at: '2026-11-24T23:59:59+05:00' });
  });

  it('warns that an activity over several days becomes one day when it is saved here', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [allDay(1, '2026-11-24', '2026-11-26')]);
    await openForm(server, { id: '101' });
    expect(await screen.findByTestId('activity-several-days')).toBeTruthy();
    expect(screen.getByText('This activity runs over more than one day')).toBeTruthy();
  });

  it('warns that a save removes the end of an activity that ends at midnight of the next day', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [{ ...timed(1, '2026-11-24', '22:00', null), end_at: '2026-11-25T00:00:00+05:00' }]);
    await openForm(server, { id: '101' });
    expect(await screen.findByTestId('activity-end-dropped')).toBeTruthy();
    expect(screen.queryByTestId('activity-several-days')).toBeNull();
  });

  it('keeps what was typed when the activity is read again while the form is open', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24', '09:30', '11:00', { title: 'Test Yoga' })]);
    const client = createQueryClient();
    const app = await openForm(server, { id: '101', client });
    await waitFor(() => expect(screen.getByTestId('activity-title').props.value).toBe('Test Yoga'));
    await type('activity-title', 'Test Typed Title');

    // A change notice, the app coming back to the front or a write being answered reads the activity again.
    await act(async () => {
      await client.invalidateQueries({ queryKey: activityDetailKey(101) });
    });
    await waitFor(() => expect(server.requests('GET /activities/:id')).toHaveLength(2));
    expect(screen.getByTestId('activity-title').props.value).toBe('Test Typed Title');
    expect(screen.queryByTestId('activity-form-skeleton')).toBeNull();

    // Going offline and back online does not start it again either.
    await app.setOnline(false);
    await app.setOnline(true);
    expect(screen.getByTestId('activity-title').props.value).toBe('Test Typed Title');
    expect(screen.queryByTestId('activity-form-skeleton')).toBeNull();
  });

  it('does not warn about an ordinary activity', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24')]);
    await openForm(server, { id: '101' });
    await screen.findByTestId('activity-title');
    expect(screen.queryByTestId('activity-several-days')).toBeNull();
  });

  it('says it cannot find an activity that does not exist', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, []);
    await openForm(server, { id: '999' });
    expect(await screen.findByTestId('activity-form-not-found')).toBeTruthy();
  });

  it('is not for a person who may not manage', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24')], { manage: false });
    await openForm(server, { id: '101', caps: READ_CAPS, session: 'employee' });
    expect(await screen.findByTestId('activity-form-forbidden')).toBeTruthy();
    expect(server.requests('GET /activities/:id')).toHaveLength(0);
  });
});
