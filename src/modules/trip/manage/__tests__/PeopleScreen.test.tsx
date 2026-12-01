/**
 * `/m/trip/[id]/people`: the manager's list. Adding staff from the picker (one tap, the picker stays open), adding a guest, taking
 * people off with a question first, the people file and its summary, a trip that is full (409), and what happens offline.
 */
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { pickDocument } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { conflict, forbidden, notFound, validationFailed } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { detail, person } from '../../testing/portal';
import { resetManageOutboxState } from '../outbox';
import { MANAGE_CAPS, SUMMARY, managed } from '../testing/portal';
import { openPeople } from '../testing/open';

jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), pickDocument: jest.fn() }));
const mockPick = pickDocument as jest.MockedFunction<typeof pickDocument>;

// A busy machine (several agents at once) answers slowly: wait longer than the default second before giving up.
configure({ asyncUtilTimeout: 6000 });

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetManageOutboxState();
  mockPick.mockReset();
});

/** The screen behind an open sheet is hidden from screen readers (and from the default queries). */
const HIDDEN = { includeHiddenElements: true } as const;

const CANDIDATES = [person(5), person(6), person(7)];

function mine(overrides: Parameters<typeof detail>[0] = {}) {
  return managed(
    detail({
      id: 1,
      name: 'Sandbank picnic',
      max_participants: 10,
      staff: [{ person: person(1) }, { person: person(2) }],
      third_party: [{ id: 7, name: 'Sample Guest', organization: 'Sample Resort', contact_number: '5550100' }],
      ...overrides,
    }),
  );
}

const open = (options: Parameters<typeof openPeople>[1] = {}) => openPeople(1, { trips: [mine()], candidates: CANDIDATES, caps: MANAGE_CAPS, ...options });

const adds = (server: { requests: (pattern: string) => unknown[] }) => server.requests('POST /trips/:id/participants');
const pickRow = (n: number) => screen.getByTestId(`trip-people-picker-row-TEST09${String(n).padStart(2, '0')}`);

describe('the list', () => {
  it('shows the staff and the guests in two sections, with the guest\'s organisation and contact number', async () => {
    await open();
    expect(await screen.findByText('Sample Person 1')).toBeTruthy();
    expect(screen.getByText('Sample Person 2')).toBeTruthy();
    expect(screen.getByText('Sample Guest')).toBeTruthy();
    expect(screen.getByText('Sample Resort · 5550100')).toBeTruthy();
    expect(screen.getByTestId('trip-people-total', HIDDEN)).toHaveTextContent('3 people on this trip');
    expect(screen.getByTestId('trip-people-seats-bar-text', { includeHiddenElements: true })).toHaveTextContent('3 of 10 places taken');
  });

  it('shows "not allowed" for a trip that is not the person\'s to manage', async () => {
    await open({ trips: [detail({ id: 1, can: { join: true, leave: false, manage: false, roll_call: false } })] });
    expect(await screen.findByTestId('trip-people-forbidden')).toBeTruthy();
    expect(screen.queryByText('Add staff')).toBeNull();
  });

  it('says it cannot find a trip that is not there', async () => {
    await open({ trips: [] });
    expect(await screen.findByTestId('trip-people-not-found')).toBeTruthy();
  });
});

describe('Add staff', () => {
  it('opens the picker with the staff who are not on the trip', async () => {
    await open();
    await screen.findByText('Sample Person 1');
    await fireEvent.press(screen.getByRole('button', { name: 'Add staff' }));
    expect(await screen.findByTestId('trip-people-picker-row-TEST0905')).toBeTruthy();
    expect(screen.getByTestId('trip-people-picker-row-TEST0906')).toBeTruthy();
    // Nobody who is on the trip is offered.
    expect(screen.queryByTestId('trip-people-picker-row-TEST0901')).toBeNull();
  });

  it('adds a person with one tap, at once on screen and once on the server, and the picker stays open for the next', async () => {
    const { server, portal } = await open();
    await screen.findByText('Sample Person 1');
    await fireEvent.press(screen.getByRole('button', { name: 'Add staff' }));
    await screen.findByTestId('trip-people-picker-row-TEST0905');

    await fireEvent.press(pickRow(5));

    // On the list behind the picker at once, and no longer offered.
    await waitFor(() => expect(within(screen.getByTestId('trip-people-staff', HIDDEN)).getByText('Sample Person 5', HIDDEN)).toBeTruthy());
    expect(screen.queryByTestId('trip-people-picker-row-TEST0905')).toBeNull();
    // The picker is still open.
    expect(screen.getByTestId('trip-people-picker')).toBeTruthy();
    await waitFor(() => expect(adds(server)).toHaveLength(1));
    expect((adds(server)[0] as { body: unknown }).body).toEqual({ staff_id: 'TEST0905' });
    expect(portal.trips[0].staff).toHaveLength(3);

    await fireEvent.press(pickRow(6));
    await waitFor(() => expect(adds(server)).toHaveLength(2));
    expect(portal.trips[0].staff.map((entry) => entry.person.staff_id)).toEqual(['TEST0901', 'TEST0902', 'TEST0905', 'TEST0906']);
    await waitFor(() => expect(screen.getByTestId('trip-people-total', HIDDEN)).toHaveTextContent('5 people on this trip'));
  });

  it('closes when it is dismissed', async () => {
    await open();
    await screen.findByText('Sample Person 1');
    await fireEvent.press(screen.getByRole('button', { name: 'Add staff' }));
    await screen.findByTestId('trip-people-picker-row-TEST0905');
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
    await waitFor(() => expect(screen.queryByTestId('trip-people-picker')).toBeNull());
  });

  it('says "This trip is full." and puts the person back when the server says there is no place left', async () => {
    const { server } = await open();
    await screen.findByText('Sample Person 1');
    // The phone thinks there are places; the server has just given the last one away.
    server.post('/trips/:id/participants', conflict('full', 'There are no places left.'), { idempotency: 'required' });
    await fireEvent.press(screen.getByRole('button', { name: 'Add staff' }));
    await screen.findByTestId('trip-people-picker-row-TEST0905');

    await fireEvent.press(pickRow(5));

    await waitFor(() => expect(toastStore.get().current).toMatchObject({ message: 'This trip is full.', tone: 'danger' }));
    // Back as it was: not on the list, counted as before, offered again.
    await waitFor(() => expect(screen.getByTestId('trip-people-total', HIDDEN)).toHaveTextContent('3 people on this trip'));
    expect(within(screen.getByTestId('trip-people-staff', HIDDEN)).queryByText('Sample Person 5', HIDDEN)).toBeNull();
    expect(await screen.findByTestId('trip-people-picker-row-TEST0905')).toBeTruthy();
  });

  it('knows a full trip at once, from the cached places, and sends nothing', async () => {
    const { server } = await open({ trips: [mine({ max_participants: 3 })] });
    await screen.findByText('Sample Person 1');
    expect(screen.getAllByText('No places left').length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Add staff' }));
    await screen.findByTestId('trip-people-picker-row-TEST0905');
    await fireEvent.press(pickRow(5));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('This trip is full.'));
    expect(adds(server)).toHaveLength(0);
  });

  it('queues the person without a connection, shows them, and sends once when the phone is back', async () => {
    const { app, server } = await open();
    await screen.findByText('Sample Person 1');
    await fireEvent.press(screen.getByRole('button', { name: 'Add staff' }));
    await screen.findByTestId('trip-people-picker-row-TEST0905');
    await app.setOnline(false);

    await fireEvent.press(pickRow(5));

    await waitFor(() => expect(within(screen.getByTestId('trip-people-staff', HIDDEN)).getByText('Sample Person 5', HIDDEN)).toBeTruthy());
    expect(adds(server)).toHaveLength(0);
    await app.setOnline(true);
    await waitFor(() => expect(adds(server)).toHaveLength(1));
  });
});

describe('taking people off', () => {
  it('asks first, then removes the person on screen and on the server', async () => {
    const { server, portal } = await open();
    await screen.findByText('Sample Person 1');

    await fireEvent.press(screen.getByRole('button', { name: 'Remove Sample Person 1' }));
    expect(await screen.findByText('Remove Sample Person 1?')).toBeTruthy();
    expect(server.requests('DELETE /trips/:id/participants/staff/:staffId')).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(within(screen.getByTestId('trip-people-staff', HIDDEN)).queryByText('Sample Person 1', HIDDEN)).toBeNull());
    await waitFor(() => expect(server.requests('DELETE /trips/:id/participants/staff/:staffId')).toHaveLength(1));
    expect(portal.trips[0].staff.map((entry) => entry.person.staff_id)).toEqual(['TEST0902']);
    expect(screen.getByTestId('trip-people-total', HIDDEN)).toHaveTextContent('2 people on this trip');
  });

  it('does nothing when the question is answered with Keep', async () => {
    const { server } = await open();
    await screen.findByText('Sample Person 1');
    await fireEvent.press(screen.getByRole('button', { name: 'Remove Sample Person 1' }));
    await screen.findByText('Remove Sample Person 1?');
    await fireEvent.press(screen.getByRole('button', { name: 'Keep' }));
    expect(server.requests('DELETE /trips/:id/participants/staff/:staffId')).toHaveLength(0);
    expect(screen.getByText('Sample Person 1')).toBeTruthy();
  });

  it('takes a guest off the same way', async () => {
    const { server, portal } = await open();
    await screen.findByText('Sample Guest');
    await fireEvent.press(screen.getByRole('button', { name: 'Remove Sample Guest' }));
    await screen.findByText('Remove Sample Guest?');
    await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(server.requests('DELETE /trips/:id/participants/third-party/:tpId')).toHaveLength(1));
    expect(portal.trips[0].third_party).toHaveLength(0);
    await waitFor(() => expect(screen.queryByText('Sample Guest')).toBeNull());
  });

  it('keeps the person off the list when the server says they were not on the trip (somebody took them off already)', async () => {
    const { server, portal } = await open();
    await screen.findByText('Sample Person 1');
    // Another manager took Person 2 off a moment ago: the server no longer has them, and says so.
    portal.trips[0].staff = portal.trips[0].staff.filter((entry) => entry.person.staff_id !== 'TEST0902');
    server.delete('/trips/:id/participants/staff/:staffId', notFound('That person is not on this trip.'), { idempotency: 'required' });
    await fireEvent.press(screen.getByRole('button', { name: 'Remove Sample Person 2' }));
    await screen.findByText('Remove Sample Person 2?');
    await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(server.requests('DELETE /trips/:id/participants/staff/:staffId')).toHaveLength(1));
    // No error toast: the person is off the trip, as the manager wanted, and the list does not bring them back.
    await waitFor(() => expect(within(screen.getByTestId('trip-people-staff', HIDDEN)).queryByText('Sample Person 2', HIDDEN)).toBeNull());
    expect(toastStore.get().current).toBeNull();
  });

  it('puts the person back and says why when the server refuses (403)', async () => {
    const { server } = await open();
    await screen.findByText('Sample Person 1');
    server.delete('/trips/:id/participants/staff/:staffId', forbidden('You may not change this trip.'), { idempotency: 'required' });
    await fireEvent.press(screen.getByRole('button', { name: 'Remove Sample Person 1' }));
    await screen.findByText('Remove Sample Person 1?');
    await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('You may not change this trip.'));
    await waitFor(() => expect(within(screen.getByTestId('trip-people-staff', HIDDEN)).getByText('Sample Person 1', HIDDEN)).toBeTruthy());
    expect(screen.getByTestId('trip-people-total', HIDDEN)).toHaveTextContent('3 people on this trip');
  });
});

describe('Add a guest', () => {
  it('asks for a name, and takes an organisation', async () => {
    const { server, portal } = await open();
    await screen.findByText('Sample Person 1');
    await fireEvent.press(screen.getByRole('button', { name: 'Add a guest' }));
    expect(await screen.findByTestId('trip-guest-sheet')).toBeTruthy();

    // No name: nothing is sent.
    await fireEvent.press(screen.getByRole('button', { name: 'Add guest' }));
    expect(await screen.findByText("Enter the guest's name.")).toBeTruthy();
    expect(server.requests('POST /trips/:id/participants/third-party')).toHaveLength(0);

    await fireEvent.changeText(screen.getByTestId('trip-guest-sheet-name'), '  Second Guest ');
    await fireEvent.changeText(screen.getByTestId('trip-guest-sheet-organization'), 'Other Resort');
    await fireEvent.press(screen.getByRole('button', { name: 'Add guest' }));

    await waitFor(() => expect(server.requests('POST /trips/:id/participants/third-party')).toHaveLength(1));
    expect((server.requests('POST /trips/:id/participants/third-party')[0] as { body: unknown }).body).toEqual({ name: 'Second Guest', organization: 'Other Resort' });
    expect(portal.trips[0].third_party).toHaveLength(2);
    await waitFor(() => expect(within(screen.getByTestId('trip-people-guests', HIDDEN)).getByText('Second Guest', HIDDEN)).toBeTruthy());
    await waitFor(() => expect(screen.queryByTestId('trip-guest-sheet')).toBeNull());
  });

  it('says "This trip is full." and takes the guest off again when the server refuses', async () => {
    const { server } = await open();
    await screen.findByText('Sample Person 1');
    server.post('/trips/:id/participants/third-party', conflict('full', 'There are no places left.'), { idempotency: 'required' });
    await fireEvent.press(screen.getByRole('button', { name: 'Add a guest' }));
    await screen.findByTestId('trip-guest-sheet');
    await fireEvent.changeText(screen.getByTestId('trip-guest-sheet-name'), 'Second Guest');
    await fireEvent.press(screen.getByRole('button', { name: 'Add guest' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('This trip is full.'));
    await waitFor(() => expect(screen.queryByText('Second Guest')).toBeNull());
  });
});

describe('Import from a file', () => {
  const picked = { uri: 'file:///cache/DocumentPicker/people.csv', name: 'people.csv', type: 'text/csv', size: 120 };

  it('sends the file, and shows what it did: added, not found, already there, skipped, and the IDs not found', async () => {
    mockPick.mockResolvedValue(picked);
    const { server, portal } = await open();
    await screen.findByText('Sample Person 1');

    await fireEvent.press(screen.getByRole('button', { name: 'Import from a file' }));

    expect(await screen.findByTestId('trip-import-summary')).toBeTruthy();
    expect(screen.getByTestId('trip-import-summary-added')).toHaveTextContent('3', { exact: false });
    expect(screen.getByTestId('trip-import-summary-duplicates')).toHaveTextContent('1', { exact: false });
    expect(screen.getByTestId('trip-import-summary-skipped')).toHaveTextContent('0', { exact: false });
    expect(screen.getByTestId('trip-import-summary-unmatched')).toHaveTextContent('1', { exact: false });
    expect(screen.getByText('TEST0999 (Sample Stranger)')).toBeTruthy();
    expect(screen.getByText(/3 added, 1 already there, 1 not found/)).toBeTruthy();

    // One multipart request with the file in the field the server reads, and a key of its own.
    const [sent] = server.requests('POST /trips/:id/participants/import') as { idempotencyKey: string | null }[];
    expect(portal.imports).toEqual([{ withFile: true }]);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(mockPick).toHaveBeenCalledWith(expect.objectContaining({ maxBytes: 2 * 1024 * 1024 }));
  });

  it('asks the server for the people again once the file was read', async () => {
    mockPick.mockResolvedValue(picked);
    const { server } = await open();
    await screen.findByText('Sample Person 1');
    const before = server.requests('GET /trips/:id').length;
    await fireEvent.press(screen.getByRole('button', { name: 'Import from a file' }));
    await screen.findByTestId('trip-import-summary');
    await waitFor(() => expect(server.requests('GET /trips/:id').length).toBeGreaterThan(before));
  });

  it('closes the summary with Done', async () => {
    mockPick.mockResolvedValue(picked);
    await open();
    await screen.findByText('Sample Person 1');
    await fireEvent.press(screen.getByRole('button', { name: 'Import from a file' }));
    await screen.findByTestId('trip-import-summary');
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('trip-import-summary')).toBeNull());
  });

  it('says a file with no IDs in it read nothing', async () => {
    mockPick.mockResolvedValue(picked);
    await open({ setup: (portal) => (portal.importSummary = { ...SUMMARY, total_rows: 0, added: 0, unmatched: 0, duplicates: 0, unmatched_list: [] }) });
    await screen.findByText('Sample Person 1');
    await fireEvent.press(screen.getByRole('button', { name: 'Import from a file' }));
    expect(await screen.findByTestId('trip-import-summary-empty')).toBeTruthy();
  });

  it('refuses while the phone is offline, with a clear sentence, and opens no picker', async () => {
    const { app, server } = await open();
    await screen.findByText('Sample Person 1');
    await app.setOnline(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Import from a file' }));
    await waitFor(() => expect(toastStore.get().current).toMatchObject({ message: 'Importing a file needs a connection. Connect and try again.', tone: 'danger' }));
    expect(mockPick).not.toHaveBeenCalled();
    expect(server.requests('POST /trips/:id/participants/import')).toHaveLength(0);
  });

  it('does nothing when the picker is closed without a file', async () => {
    mockPick.mockResolvedValue({ canceled: true });
    const { server } = await open();
    await screen.findByText('Sample Person 1');
    await fireEvent.press(screen.getByRole('button', { name: 'Import from a file' }));
    await waitFor(() => expect(mockPick).toHaveBeenCalled());
    expect(server.requests('POST /trips/:id/participants/import')).toHaveLength(0);
    expect(screen.queryByTestId('trip-import-summary')).toBeNull();
  });

  it('says what is wrong with the file when the server refuses it (422)', async () => {
    mockPick.mockResolvedValue(picked);
    const { server } = await open();
    await screen.findByText('Sample Person 1');
    server.post('/trips/:id/participants/import', validationFailed({ file: ['The file must be a CSV or text file.'] }, 'The file must be a CSV or text file.'), { idempotency: 'required' });
    await fireEvent.press(screen.getByRole('button', { name: 'Import from a file' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('The file must be a CSV or text file.'));
    expect(screen.queryByTestId('trip-import-summary')).toBeNull();
  });
});
