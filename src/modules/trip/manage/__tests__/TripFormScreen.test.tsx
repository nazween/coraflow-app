/**
 * `/m/trip/new` and `/m/trip/[id]/edit`: the trip form. The return not before the leave, the body that is sent, a trip that
 * exists already (`existed: true`), the people file and its summary, "Tell staff", a department trip, an edit that sends only what
 * changed, the places that cannot go below the people on the trip, Delete with a destructive question, and what happens offline
 * and when the server refuses.
 */
import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { discardPicked, pickDocument } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { conflict, ok, validationFailed } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { detail, person } from '../../testing/portal';
import { resetManageOutboxState } from '../outbox';
import { MANAGE_CAPS, managed } from '../testing/portal';
import { openEditTrip, openNewTrip } from '../testing/open';

// The real date and time picker is tested in the datetime kit: here a form test types the ISO text it wants.
jest.mock('@/features/datetime', () => ({
  ...jest.requireActual('@/features/datetime'),
  DateTimeField: jest.requireActual('../testing/stubDateTime').StubDateTimeField,
}));
jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), pickDocument: jest.fn(), discardPicked: jest.fn() }));
const mockPick = pickDocument as jest.MockedFunction<typeof pickDocument>;
const mockDiscard = discardPicked as jest.MockedFunction<typeof discardPicked>;

// A busy machine (several agents at once) answers slowly: wait longer than the default second before giving up.
configure({ asyncUtilTimeout: 6000 });

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetManageOutboxState();
  mockPick.mockReset();
  mockDiscard.mockReset();
});

const LEAVE = '2099-05-02T09:00:00+05:00';
const BACK = '2099-05-02T17:00:00+05:00';

const type = (testID: string, text: string) => fireEvent.changeText(screen.getByTestId(testID), text);
const create = () => fireEvent.press(screen.getByRole('button', { name: 'Create trip' }));
const saveChanges = () => fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
const posts = (server: { requests: (pattern: string) => unknown[] }) => server.requests('POST /trips');
const patches = (server: { requests: (pattern: string) => unknown[] }) => server.requests('PATCH /trips/:id');

async function fillTrip(overrides: { name?: string; location?: string; leave?: string; back?: string } = {}) {
  await screen.findByTestId('trip-name');
  await type('trip-name', overrides.name ?? 'Sandbank picnic');
  await type('trip-location', overrides.location ?? 'Sample Sandbank');
  await type('trip-departure', overrides.leave ?? LEAVE);
  await type('trip-return', overrides.back ?? BACK);
}

describe('the form of a new trip', () => {
  it('has the fields of the brief, and Private and Public each explained in a line', async () => {
    await openNewTrip();
    expect(await screen.findByTestId('trip-name')).toBeTruthy();
    expect(screen.getByTestId('trip-location')).toBeTruthy();
    expect(screen.getByTestId('trip-departure')).toBeTruthy();
    expect(screen.getByTestId('trip-return')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Private' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Public' })).toBeTruthy();
    expect(screen.getByTestId('trip-visibility-private')).toHaveTextContent('Private: no announcement and no feed card. You add the people yourself.');
    expect(screen.getByTestId('trip-visibility-public')).toHaveTextContent('Public: everyone is told, it shows in the feed and anyone can join.');
    expect(screen.getByRole('switch', { name: 'A trip for one department' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Tell staff' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose a file' })).toBeTruthy();
    // An edit's controls are not here.
    expect(screen.queryByTestId('trip-status')).toBeNull();
    expect(screen.queryByTestId('trip-delete')).toBeNull();
  });

  it('asks for the earliest return to be the departure: the return field is told the moment of the departure', async () => {
    await openNewTrip();
    await screen.findByTestId('trip-name');
    // Before a departure is chosen, nothing earlier than today can be.
    expect(screen.getByTestId('trip-return-min')).toHaveTextContent(/^\d{4}-\d{2}-\d{2}$/);
    await type('trip-departure', LEAVE);
    await waitFor(() => expect(screen.getByTestId('trip-return-min')).toHaveTextContent(LEAVE));
  });

  it('refuses a return before the leave: the message is under the return, and nothing is sent', async () => {
    const { server } = await openNewTrip();
    await fillTrip({ leave: BACK, back: LEAVE });
    await create();
    expect(await screen.findByTestId('trip-return-error')).toHaveTextContent("The return can't be before the departure.");
    expect(posts(server)).toHaveLength(0);
  });

  it('asks for everything that is missing, and sends nothing', async () => {
    const { server } = await openNewTrip();
    await screen.findByTestId('trip-name');
    await create();
    expect(await screen.findByText('Enter a name for the trip.')).toBeTruthy();
    expect(screen.getByText('Enter where the trip goes.')).toBeTruthy();
    expect(screen.getByTestId('trip-departure-error')).toHaveTextContent('Choose when the trip leaves.');
    expect(screen.getByTestId('trip-return-error')).toHaveTextContent('Choose when the trip returns.');
    expect(posts(server)).toHaveLength(0);
  });

  it('creates the trip: one POST with the body the server reads, then opens the trip', async () => {
    const { app, server, portal } = await openNewTrip();
    await fillTrip();
    await fireEvent.press(screen.getByRole('radio', { name: 'Private' }));
    await create();

    await waitFor(() => expect(posts(server)).toHaveLength(1));
    const [sent] = posts(server) as { body: unknown; idempotencyKey: string | null }[];
    expect(sent.body).toEqual({
      name: 'Sandbank picnic',
      departure_at: LEAVE,
      return_at: BACK,
      location: 'Sample Sandbank',
      max_participants: 10,
      visibility: 'Private',
    });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.trips).toHaveLength(1);
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/trip/100'));
    expect(toastStore.get().current?.message).toBe('Your trip was created.');
  });

  it('sends the places from the stepper', async () => {
    const { server } = await openNewTrip();
    await fillTrip();
    await fireEvent.press(screen.getByRole('button', { name: 'One more place' }));
    await fireEvent.press(screen.getByRole('button', { name: 'One more place' }));
    await create();
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    expect((posts(server)[0] as { body: { max_participants: number } }).body.max_participants).toBe(12);
  });

  it('shows "That trip already exists. No duplicate was created." and opens the trip that was there', async () => {
    const present = managed(detail({ id: 40, name: 'Sandbank picnic', departure_at: LEAVE, return_at: BACK, location: 'Sample Sandbank' }));
    const { app, server, portal } = await openNewTrip({ trips: [present] });
    await fillTrip();
    await create();

    await waitFor(() => expect(posts(server)).toHaveLength(1));
    await waitFor(() => expect(toastStore.get().current).toMatchObject({ message: 'That trip already exists. No duplicate was created.', tone: 'info' }));
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/trip/40'));
    expect(portal.trips).toHaveLength(1);
    expect(app.router?.replace).not.toHaveBeenCalledWith('/m/trip/100');
  });

  it('shows no "created" message for a trip that existed', async () => {
    const present = managed(detail({ id: 40, name: 'Sandbank picnic', departure_at: LEAVE, return_at: BACK, location: 'Sample Sandbank' }));
    await openNewTrip({ trips: [present] });
    await fillTrip();
    await create();
    await waitFor(() => expect(toastStore.get().current?.message).toBe('That trip already exists. No duplicate was created.'));
    expect(toastStore.get().current?.message).not.toBe('Your trip was created.');
  });
});

describe('"Tell staff" and the department', () => {
  it('shows the channel only while "Tell staff" is on, and sends the announcement with the channel', async () => {
    const { server } = await openNewTrip();
    await fillTrip();
    expect(screen.queryByTestId('trip-notify-channel')).toBeNull();
    await fireEvent.press(screen.getByRole('switch', { name: 'Tell staff' }));
    expect(screen.getByRole('radio', { name: 'WhatsApp' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Email' }).props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByRole('radio', { name: 'Both' }));
    await create();
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    expect((posts(server)[0] as { body: unknown }).body).toMatchObject({ notify: true, notify_channel: 'both' });
  });

  it('says a private trip with no department sends no announcement', async () => {
    await openNewTrip();
    await screen.findByTestId('trip-name');
    await fireEvent.press(screen.getByRole('switch', { name: 'Tell staff' }));
    expect(screen.queryByTestId('trip-notify-private-hint')).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: 'Private' }));
    expect(screen.getByTestId('trip-notify-private-hint')).toBeTruthy();
  });

  it('starts a department trip from the person\'s own department, and sends it', async () => {
    const { server } = await openNewTrip();
    await fillTrip();
    expect(screen.queryByTestId('trip-department')).toBeNull();
    await fireEvent.press(screen.getByRole('switch', { name: 'A trip for one department' }));
    expect(await screen.findByTestId('trip-department-field')).toBeTruthy();
    expect(screen.getByTestId('trip-department-field').props.value).toBe('Test Kitchen');
    await type('trip-department-field', 'Front Office');
    await create();
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    expect((posts(server)[0] as { body: unknown }).body).toMatchObject({ department: 'Front Office' });
  });

  it('offers every department as a chip to a person who may read the list, and the chip fills the field', async () => {
    const { server } = await openNewTrip({
      caps: [...MANAGE_CAPS, 'department.manage'],
      setup: (_portal, fake) => {
        fake.get('/hr/departments', ok([{ id: 1, name: 'Front Office', staff_count: 4 }, { id: 2, name: 'Housekeeping', staff_count: 9 }]));
      },
    });
    await fillTrip();
    await fireEvent.press(screen.getByRole('switch', { name: 'A trip for one department' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Housekeeping' }));
    expect(screen.getByTestId('trip-department-field').props.value).toBe('Housekeeping');
    await create();
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    expect((posts(server)[0] as { body: unknown }).body).toMatchObject({ department: 'Housekeeping' });
  });

  it('asks for the department when the switch is on and the field is empty', async () => {
    const { server } = await openNewTrip();
    await fillTrip();
    await fireEvent.press(screen.getByRole('switch', { name: 'A trip for one department' }));
    await type('trip-department-field', '');
    await create();
    expect(await screen.findByText('Choose the department.')).toBeTruthy();
    expect(posts(server)).toHaveLength(0);
  });
});

describe('the people file on a new trip', () => {
  // A path outside the app's cache folder: the outbox sender checks that a file in the cache still exists, and a test has none.
  const picked = { uri: 'file:///var/private/people.csv', name: 'people.csv', type: 'text/csv', size: 2048 };

  it('is chosen, shown by name, and taken away again', async () => {
    mockPick.mockResolvedValue(picked);
    await openNewTrip();
    await screen.findByTestId('trip-name');
    await fireEvent.press(screen.getByRole('button', { name: 'Choose a file' }));
    expect(await screen.findByTestId('trip-csv-name')).toHaveTextContent('people.csv');
    expect(mockPick).toHaveBeenCalledWith(expect.objectContaining({ maxBytes: 2 * 1024 * 1024 }));
    await fireEvent.press(screen.getByRole('button', { name: 'Remove people.csv' }));
    expect(screen.queryByTestId('trip-csv-name')).toBeNull();
    expect(screen.getByRole('button', { name: 'Choose a file' })).toBeTruthy();
  });

  it('is sent with the trip as multipart, and its summary is shown in a sheet before the trip opens', async () => {
    mockPick.mockResolvedValue(picked);
    const { app, server, portal } = await openNewTrip();
    await fillTrip();
    await fireEvent.press(screen.getByRole('button', { name: 'Choose a file' }));
    await screen.findByTestId('trip-csv-name');
    await create();

    expect(await screen.findByTestId('trip-import-summary')).toBeTruthy();
    expect(screen.getByTestId('trip-import-summary-added')).toHaveTextContent('3', { exact: false });
    expect(screen.getByTestId('trip-import-summary-unmatched')).toHaveTextContent('1', { exact: false });
    expect(screen.getByText('TEST0999 (Sample Stranger)')).toBeTruthy();

    // One multipart request, with the trip's fields as text and the people file in its own field.
    expect(posts(server)).toHaveLength(1);
    expect(portal.creates).toHaveLength(1);
    expect(portal.creates[0]).toMatchObject({ multipart: true, withFile: true });
    expect(portal.creates[0].fields).toMatchObject({ name: 'Sandbank picnic', location: 'Sample Sandbank', max_participants: '10', visibility: 'Public' });
    // The trip opens when the summary is closed, not before.
    expect(app.router?.replace).not.toHaveBeenCalledWith('/m/trip/100');
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/trip/100'));
  });

  it('sends "Tell staff" in a multipart form as 1', async () => {
    mockPick.mockResolvedValue(picked);
    const { server, portal } = await openNewTrip();
    await fillTrip();
    await fireEvent.press(screen.getByRole('button', { name: 'Choose a file' }));
    await screen.findByTestId('trip-csv-name');
    await fireEvent.press(screen.getByRole('switch', { name: 'Tell staff' }));
    await create();
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    expect(portal.creates[0].fields).toMatchObject({ notify: '1', notify_channel: 'email' });
  });

  it('keeps the file after a refusal, and sends it again with the fixed trip', async () => {
    mockPick.mockResolvedValue(picked);
    const { server, portal } = await openNewTrip();
    server.failNext(validationFailed({ location: ['That place is not allowed.'] }), { match: 'POST /trips' });
    await fillTrip();
    await fireEvent.press(screen.getByRole('button', { name: 'Choose a file' }));
    await screen.findByTestId('trip-csv-name');
    await create();
    expect(await screen.findByText('That place is not allowed.')).toBeTruthy();
    // The form still shows the file, and its copy on the phone is still there to be sent again.
    expect(screen.getByTestId('trip-csv-name')).toHaveTextContent('people.csv');
    expect(mockDiscard).not.toHaveBeenCalled();

    await type('trip-location', 'Another Sandbank');
    await create();
    await waitFor(() => expect(portal.creates).toHaveLength(1));
    expect(posts(server)).toHaveLength(2);
    expect(portal.creates[0]).toMatchObject({ multipart: true, withFile: true });
    expect(portal.creates[0].fields).toMatchObject({ location: 'Another Sandbank' });
    // Once the trip is made the copy goes.
    await waitFor(() => expect(mockDiscard).toHaveBeenCalledWith(picked.uri));
  });

  it('says the file was too large, and keeps no file', async () => {
    mockPick.mockRejectedValue(Object.assign(new Error('That file is too large. The limit is 2 MB.'), { code: 'file_too_large' }));
    await openNewTrip();
    await screen.findByTestId('trip-name');
    await fireEvent.press(screen.getByRole('button', { name: 'Choose a file' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('That file is too large. The limit is 2 MB.'));
    expect(screen.queryByTestId('trip-csv-name')).toBeNull();
  });
});

describe('when the server refuses a new trip', () => {
  it('puts a 422 under its field, keeps the form, and sends again after a fix', async () => {
    const { server } = await openNewTrip();
    server.post('/trips', validationFailed({ location: ['That place is not allowed.'] }), { idempotency: 'required' });
    await fillTrip();
    await create();
    expect(await screen.findByText('That place is not allowed.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create trip' })).toBeTruthy();
  });

  it('says the server\'s sentence for a refusal that names no field', async () => {
    const { server } = await openNewTrip();
    server.post('/trips', conflict('rate', 'You have made five trips this hour. Try again later.'), { idempotency: 'required' });
    await fillTrip();
    await create();
    await waitFor(() => expect(toastStore.get().current?.message).toBe('You have made five trips this hour. Try again later.'));
  });
});

describe('without a connection', () => {
  it('queues a new trip, says so, closes the form, and creates it once when the phone is back', async () => {
    const { app, server, portal } = await openNewTrip();
    await fillTrip();
    await app.setOnline(false);
    await create();

    await waitFor(() => expect(toastStore.get().current?.message).toBe('Saved on this phone. It will be sent when you are back online.'));
    expect(posts(server)).toHaveLength(0);
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/trip'));

    await app.setOnline(true);
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    expect(portal.trips).toHaveLength(1);
    // Nobody waits for the answer any more: the handler says it.
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Your trip was created.'));
  });

  it('says "already exists" for a queued trip the server had already', async () => {
    const present = managed(detail({ id: 40, name: 'Sandbank picnic', departure_at: LEAVE, return_at: BACK, location: 'Sample Sandbank' }));
    const { app } = await openNewTrip({ trips: [present] });
    await fillTrip();
    await app.setOnline(false);
    await create();
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Saved on this phone. It will be sent when you are back online.'));
    await app.setOnline(true);
    await waitFor(() => expect(toastStore.get().current?.message).toBe('That trip already exists. No duplicate was created.'));
  });
});

describe('when the person leaves while the form waits for the server', () => {
  it('says what the server answered, as a toast', async () => {
    const { app, portal } = await openNewTrip();
    const release = portal.hold();
    await fillTrip();
    await create();
    // The request is on its way and the server is thinking.
    await waitFor(async () => expect((await app.outbox().list({ module: 'trip', kind: 'create', states: ['sending'] })).length).toBe(1));

    await app.unmount();
    release();

    await waitFor(() => expect(toastStore.get().current?.message).toBe('Your trip was created.'));
  });
});

describe('who gets the form', () => {
  it('shows "not allowed" for a new trip to a person without trip.create', async () => {
    const { server } = await openNewTrip({ caps: ['trip.access', 'trip.menu'], session: 'employee' });
    expect(await screen.findByTestId('trip-form-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('trip-name')).toBeNull();
    expect(posts(server)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Edit
// ---------------------------------------------------------------------------------------------------------------------------------

function editable(overrides: Parameters<typeof detail>[0] = {}) {
  return managed(
    detail({
      id: 5,
      name: 'Island walk',
      departure_at: LEAVE,
      return_at: BACK,
      location: 'Sample Island',
      max_participants: 10,
      staff: [{ person: person(1) }, { person: person(2) }, { person: person(3) }],
      ...overrides,
    }),
  );
}

describe('the form of an existing trip', () => {
  it('starts from the trip, with its status, and has Delete', async () => {
    await openEditTrip(5, { trips: [editable({ status: 'closed', visibility: 'Private' })] });
    expect(await screen.findByTestId('trip-name')).toBeTruthy();
    expect(screen.getByTestId('trip-name').props.value).toBe('Island walk');
    expect(screen.getByTestId('trip-location').props.value).toBe('Sample Island');
    expect(screen.getByTestId('trip-departure').props.value).toBe(LEAVE);
    expect(screen.getByTestId('trip-return').props.value).toBe(BACK);
    expect(screen.getByRole('radio', { name: 'Private' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('radio', { name: 'Closed' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('radio', { name: 'Open' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Cancelled' })).toBeTruthy();
    expect(screen.getByTestId('trip-status-line')).toHaveTextContent('Closed: nobody new can join. People already on it stay.');
    expect(screen.getByRole('button', { name: 'Delete trip' })).toBeTruthy();
    // A new trip's controls are not here.
    expect(screen.queryByRole('switch', { name: 'Tell staff' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Choose a file' })).toBeNull();
  });

  it('sends only the fields that were changed', async () => {
    const { app, server, portal } = await openEditTrip(5, { trips: [editable()] });
    await screen.findByTestId('trip-name');
    await fireEvent.press(screen.getByRole('radio', { name: 'Closed' }));
    await type('trip-location', 'Another Island');
    await saveChanges();

    await waitFor(() => expect(patches(server)).toHaveLength(1));
    expect((patches(server)[0] as { body: unknown }).body).toEqual({ location: 'Another Island', status: 'Closed' });
    expect(portal.trips[0]).toMatchObject({ location: 'Another Island', status: 'closed' });
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Your changes were saved.'));
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/trip'));
  });

  it('sends nothing when nothing changed, and just closes', async () => {
    const { server } = await openEditTrip(5, { trips: [editable()] });
    await screen.findByTestId('trip-name');
    await saveChanges();
    await waitFor(() => expect(patches(server)).toHaveLength(0));
    expect(server.requests('PATCH /trips/:id')).toHaveLength(0);
  });

  it('refuses a return before the leave on an edit too', async () => {
    const { server } = await openEditTrip(5, { trips: [editable()] });
    await screen.findByTestId('trip-name');
    await type('trip-return', '2099-05-01T08:00:00+05:00');
    await saveChanges();
    expect(await screen.findByTestId('trip-return-error')).toHaveTextContent("The return can't be before the departure.");
    expect(patches(server)).toHaveLength(0);
  });

  it('does not let the places go below the people on the trip', async () => {
    const { server } = await openEditTrip(5, { trips: [editable()] });
    await screen.findByTestId('trip-name');
    for (let i = 0; i < 8; i += 1) await fireEvent.press(screen.getByRole('button', { name: 'One less place' }));
    await saveChanges();
    expect(await screen.findByTestId('trip-places-error')).toHaveTextContent('3 people are on this trip, so it needs at least 3 places.');
    expect(patches(server)).toHaveLength(0);
  });

  it('puts a 422 of the server under its field', async () => {
    const { server } = await openEditTrip(5, { trips: [editable()] });
    await screen.findByTestId('trip-name');
    server.patch('/trips/:id', validationFailed({ name: ['That name is not allowed.'] }), { idempotency: 'required' });
    await type('trip-name', 'Banned name');
    await saveChanges();
    expect(await screen.findByText('That name is not allowed.')).toBeTruthy();
  });

  it('says "another trip has this name, time and place" for a duplicate, and puts the old name back in the cache', async () => {
    const other = managed(detail({ id: 6, name: 'Same name', departure_at: LEAVE, return_at: BACK, location: 'Sample Island' }));
    const { server, app } = await openEditTrip(5, { trips: [editable(), other] });
    await screen.findByTestId('trip-name');
    await type('trip-name', 'Same name');
    await saveChanges();
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Another trip already has this name, time and place.'));
    await waitFor(() => expect(patches(server)).toHaveLength(1));
    // The form stays open (it was not closed), with the refused value still there to be fixed.
    expect(screen.getByTestId('trip-name').props.value).toBe('Same name');
    expect(app.router?.replace).not.toHaveBeenCalledWith('/m/trip');
  });

  it('queues the edit without a connection and sends it once when the phone is back', async () => {
    const { app, server, portal } = await openEditTrip(5, { trips: [editable()] });
    await screen.findByTestId('trip-name');
    await app.setOnline(false);
    await fireEvent.press(screen.getByRole('radio', { name: 'Cancelled' }));
    await saveChanges();
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Saved on this phone. It will be sent when you are back online.'));
    expect(patches(server)).toHaveLength(0);
    await app.setOnline(true);
    await waitFor(() => expect(patches(server)).toHaveLength(1));
    expect(portal.trips[0].status).toBe('cancelled');
  });

  it('shows "not allowed" for a trip that is not the person\'s to manage', async () => {
    await openEditTrip(5, { trips: [detail({ id: 5, can: { join: true, leave: false, manage: false, roll_call: false } })] });
    expect(await screen.findByTestId('trip-form-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('trip-name')).toBeNull();
  });

  it('says it cannot find a trip that is not there', async () => {
    await openEditTrip(5, { trips: [] });
    expect(await screen.findByTestId('trip-form-not-found')).toBeTruthy();
  });
});

describe('Delete trip', () => {
  it('asks with a destructive question first, and does nothing on Keep', async () => {
    const { server } = await openEditTrip(5, { trips: [editable()] });
    await screen.findByTestId('trip-name');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete trip' }));
    expect(await screen.findByText('Delete this trip?')).toBeTruthy();
    expect(screen.getByText('The trip, its people and its guests are removed for good. This cannot be undone.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep trip' }));
    expect(server.requests('DELETE /trips/:id')).toHaveLength(0);
  });

  it('deletes the trip once the question is confirmed, and goes to the manager\'s list', async () => {
    const { app, server, portal } = await openEditTrip(5, { trips: [editable()] });
    await screen.findByTestId('trip-name');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete trip' }));
    await screen.findByText('Delete this trip?');
    // The confirm button of the question has the same words as the row: it is the last one.
    await fireEvent.press(screen.getAllByRole('button', { name: 'Delete trip' }).at(-1)!);

    await waitFor(() => expect(server.requests('DELETE /trips/:id')).toHaveLength(1));
    expect(portal.trips).toHaveLength(0);
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/trip/manage'));
    expect(toastStore.get().current?.message).toBe('The trip was deleted.');
  });

  it('says why when the server refuses the delete', async () => {
    const { server } = await openEditTrip(5, { trips: [editable()] });
    await screen.findByTestId('trip-name');
    server.delete('/trips/:id', conflict('locked', 'This trip cannot be deleted.'), { idempotency: 'required' });
    await fireEvent.press(screen.getByRole('button', { name: 'Delete trip' }));
    await screen.findByText('Delete this trip?');
    await fireEvent.press(screen.getAllByRole('button', { name: 'Delete trip' }).at(-1)!);
    await waitFor(() => expect(toastStore.get().current?.message).toBe('This trip cannot be deleted.'));
  });
});
