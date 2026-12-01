/**
 * The Accommodation overview through the harness: a stand-in portal that keeps the rooms and answers as the real routes do, the
 * real screen, sheets, toasts and confirmations. One group per behaviour of the task: the block switch and the numbers, the grid
 * and the search, the room sheet and its writes (a move, a refusal, captains, flags, edits, photos, delete), sending a write
 * again after a lost answer, Rotate captains, Export, where screen reader focus goes, and the states of a screen.
 */
import { AccessibilityInfo } from 'react-native';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { env } from '@/env';
import { discardPicked, downloadAndShare, pickImage, type PickedImage } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden, ok, renderWithApp, type FakeServer } from '@/testing';

import { OverviewScreen } from '../screens/OverviewScreen';
import { accommodationPortal, type AccommodationPortal } from '../testing/portal';

jest.mock('@/lib/files', () => {
  const actual = jest.requireActual('@/lib/files');
  // discardPicked keeps doing its work; the tests only count what it is asked to delete.
  return { ...actual, pickImage: jest.fn(), downloadAndShare: jest.fn(), discardPicked: jest.fn((...args: unknown[]) => actual.discardPicked(...args)) };
});
const pick = pickImage as jest.MockedFunction<typeof pickImage>;
const download = downloadAndShare as jest.MockedFunction<typeof downloadAndShare>;
const discard = discardPicked as jest.MockedFunction<typeof discardPicked>;

// A test renderer has no native views, so findNodeHandle finds nothing: give any ref'd view a handle (as the sheets' own tests do).
// Each view gets its own handle (its position in `handleViews`, plus one), so a test can tell which control got focus.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

const CAPS = ['accommodation.access', 'accommodation.manage', 'accommodation.menu'];

/** The ids of the seed rooms. */
const ROOM = { A01: 1, A02: 2, A03: 3, B12: 4, B13: 5, C01: 6 } as const;

const PICKED: PickedImage = { uri: 'file:///cache/ImagePicker/room.jpg', name: 'room.jpg', type: 'image/jpeg', size: 240_000, width: 1200, height: 900 };

/** The sentence for a write whose answer never arrived. */
const NO_ANSWER = 'Check your connection and try again.';
/** The sentence for a write whose answer could not be read. */
const UNREADABLE = "CoraFlow couldn't read the answer. The rooms are being loaded again to show what changed.";

let lastPortal: AccommodationPortal;
/** Every view that asked the renderer for a node handle, in the order asked. Handle n belongs to the nth of them. */
let handleViews: unknown[] = [];
let nodeHandle: jest.SpyInstance;

/** The assignment id of a seed occupant by name, as the stand-in portal made it. */
function screenAssignment(name: string): number {
  const found = lastPortal.rooms.flatMap((room) => room.occupants).find((item) => item.name === name);
  return (found as { assignment_id: number }).assignment_id;
}

async function open(portal: AccommodationPortal = accommodationPortal(), options: { caps?: string[]; offline?: boolean } = {}) {
  lastPortal = portal;
  const app = await renderWithApp(<OverviewScreen />, { session: 'hrHod', caps: options.caps ?? CAPS, server: portal.server, offline: options.offline });
  return { app, portal, server: portal.server };
}

const card = (id: number) => screen.getByTestId(`accommodation-room-${id}`);
const overviewReads = (server: FakeServer) => server.requests('GET /accommodation').length;

async function openRoom(id: number) {
  await fireEvent.press(await screen.findByTestId(`accommodation-room-${id}`));
  return screen.findByTestId('accommodation-room-sheet');
}

/**
 * Presses a button of the question that is asked in an action sheet, by its words. The action sheet is drawn after every other
 * sheet, so when a screen button has the same words (the Delete room button and the "Delete room" answer), it is the last one.
 */
async function answer(label: string) {
  const buttons = await screen.findAllByRole('button', { name: label });
  await fireEvent.press(buttons[buttons.length - 1]);
}

/**
 * Where screen reader focus was moved, in order: the testID of the view, or its words. Only the moves since `from` (a number of
 * moves) are listed.
 */
function focusMoves(focus: jest.SpyInstance, from = 0): string[] {
  return focus.mock.calls.slice(from).map(([handle]: [number]) => {
    const view = handleViews[handle - 1] as { props?: { testID?: string; children?: unknown } } | undefined;
    const { testID, children } = view?.props ?? {};
    return typeof testID === 'string' ? testID : String(children);
  });
}

beforeEach(() => {
  // While a sheet is open the screen behind it is hidden from a screen reader, and so is the toast: the tests look at both.
  // The library puts its settings back after every test, so this is set again before each one.
  configure({ defaultIncludeHiddenElements: true });
  resetNetMonitor();
  handleViews = [];
  nodeHandle = jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => {
    if (!node) return null;
    handleViews.push(node);
    return handleViews.length;
  });
  pick.mockReset();
  pick.mockResolvedValue({ canceled: true });
  download.mockReset();
  download.mockResolvedValue({ shared: true, fileName: 'Accommodation.xlsx' });
  discard.mockClear();
});

// Only this file's own spy is put back: restoring every mock would also undo the ones the test harness made.
afterEach(() => {
  nodeHandle.mockRestore();
});

describe('the blocks and the numbers', () => {
  it('lists the blocks the server sends and opens on the first, with its three numbers', async () => {
    const { server, app } = await open();

    expect(await screen.findByTestId('accommodation-grid')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Block A, 3 rooms' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Block B, 2 rooms' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Block C, 1 room' })).toBeTruthy();

    // Block A: 3 rooms, 3 + 3 + 2 beds, 3 people.
    const stats = screen.getByTestId('accommodation-stats');
    expect(within(stats).getByLabelText('Rooms: 3.')).toBeTruthy();
    expect(within(stats).getByLabelText('Beds: 8.')).toBeTruthy();
    expect(within(stats).getByLabelText('Occupied: 3, of 8 beds.')).toBeTruthy();

    const [sent] = server.requests('GET /accommodation');
    expect(sent.bearer).toBe(app.token);
  });

  it('shows the rooms of the chosen block and its numbers', async () => {
    await open();
    await screen.findByTestId('accommodation-grid');
    expect(screen.queryByTestId(`accommodation-room-${ROOM.B12}`)).toBeNull();

    await fireEvent.press(screen.getByRole('radio', { name: 'Block B, 2 rooms' }));

    expect(await screen.findByTestId(`accommodation-room-${ROOM.B12}`)).toBeTruthy();
    expect(screen.getByTestId(`accommodation-room-${ROOM.B13}`)).toBeTruthy();
    expect(screen.queryByTestId(`accommodation-room-${ROOM.A01}`)).toBeNull();
    const stats = screen.getByTestId('accommodation-stats');
    expect(within(stats).getByLabelText('Beds: 8.')).toBeTruthy();
    expect(within(stats).getByLabelText('Occupied: 5, of 8 beds.')).toBeTruthy();
  });

  it('opens on the block the route asks for', async () => {
    const portal = accommodationPortal();
    await renderWithApp(<OverviewScreen initialBlock="B" />, { session: 'hrHod', caps: CAPS, server: portal.server });
    expect(await screen.findByTestId(`accommodation-room-${ROOM.B12}`)).toBeTruthy();
  });
});

describe('the room cards', () => {
  it('show the room number, a dot for each bed, the flag as a pill and the captain mark with the word', async () => {
    await open();
    await screen.findByTestId('accommodation-grid');

    const a01 = card(ROOM.A01);
    expect(within(a01).getByText('A-01')).toBeTruthy();
    expect(within(a01).getAllByTestId('bed-dot-filled')).toHaveLength(2);
    expect(within(a01).getAllByTestId('bed-dot-free')).toHaveLength(1);
    expect(within(a01).getByText('2 of 3 beds')).toBeTruthy();
    // The flag: an icon and its words. The captain: an icon, the word and the name.
    expect(within(a01).getByText('Needs maintenance')).toBeTruthy();
    expect(within(a01).getByText('Captain')).toBeTruthy();
    expect(within(a01).getByText('Test Person One')).toBeTruthy();
    expect(a01.props.accessibilityLabel).toBe('Room A-01, Block A, 2 of 3 beds, flagged: Needs maintenance, captain Test Person One');

    // A room with nobody in it has no captain mark and no flag.
    const a02 = card(ROOM.A02);
    expect(within(a02).getAllByTestId('bed-dot-free')).toHaveLength(3);
    expect(within(a02).queryByText('Captain')).toBeNull();
    expect(within(a02).queryByTestId(`accommodation-room-${ROOM.A02}-flag`)).toBeNull();
  });

  it('say "Full" for a full room', async () => {
    await open();
    await fireEvent.press(await screen.findByRole('radio', { name: 'Block B, 2 rooms' }));
    expect(within(await screen.findByTestId(`accommodation-room-${ROOM.B12}`)).getByText('Full · 4 of 4 beds')).toBeTruthy();
  });
});

describe('the search', () => {
  it('narrows the block by room number', async () => {
    await open();
    await screen.findByTestId('accommodation-grid');

    await fireEvent.changeText(screen.getByTestId('accommodation-search'), 'a-02');

    expect(screen.getByTestId(`accommodation-room-${ROOM.A02}`)).toBeTruthy();
    expect(screen.queryByTestId(`accommodation-room-${ROOM.A01}`)).toBeNull();
    expect(screen.queryByTestId(`accommodation-room-${ROOM.A03}`)).toBeNull();
  });

  it('narrows the block by the name of an occupant', async () => {
    await open();
    await screen.findByTestId('accommodation-grid');

    await fireEvent.changeText(screen.getByTestId('accommodation-search'), 'person three');

    expect(screen.getByTestId(`accommodation-room-${ROOM.A03}`)).toBeTruthy();
    expect(screen.queryByTestId(`accommodation-room-${ROOM.A01}`)).toBeNull();
  });

  it('says where the match is when the block has none, and goes there', async () => {
    await open();
    await screen.findByTestId('accommodation-grid');

    await fireEvent.changeText(screen.getByTestId('accommodation-search'), 'contractor');

    expect(await screen.findByTestId('accommodation-no-match')).toBeTruthy();
    expect(screen.getByText('No match in Block A')).toBeTruthy();
    expect(screen.getByText('1 room matches in Block B.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Show Block B' }));

    expect(await screen.findByTestId(`accommodation-room-${ROOM.B13}`)).toBeTruthy();
    expect(screen.queryByTestId('accommodation-no-match')).toBeNull();
  });

  it('says so when nothing matches anywhere', async () => {
    await open();
    await screen.findByTestId('accommodation-grid');
    await fireEvent.changeText(screen.getByTestId('accommodation-search'), 'zzz');
    expect(await screen.findByText('Try a different room number or name.')).toBeTruthy();
  });
});

describe('the room sheet', () => {
  it('lists the occupants with name, department, the captain mark and the external mark', async () => {
    await open();
    const sheet = await openRoom(ROOM.A01);

    expect(within(sheet).getByText('Test Person One')).toBeTruthy();
    expect(within(sheet).getByText('TEST0201 · Test Housekeeping')).toBeTruthy();
    expect(within(sheet).getByText('Test Person Two')).toBeTruthy();
    const one = within(sheet).getByTestId(`accommodation-occupant-${screenAssignment('Test Person One')}`);
    expect(within(one).getByText('Captain')).toBeTruthy();
    expect(within(sheet).getByText('Needs maintenance')).toBeTruthy();
    expect(within(sheet).getByText('Near the stairs')).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'Remove Test Person Two from the room' })).toBeTruthy();
  });

  it('shows an external guest with the External mark and no captain button', async () => {
    await open();
    await fireEvent.press(await screen.findByRole('radio', { name: 'Block B, 2 rooms' }));
    const sheet = await openRoom(ROOM.B13);

    expect(within(sheet).getByText('Test Contractor')).toBeTruthy();
    expect(within(sheet).getByText('External')).toBeTruthy();
    expect(within(sheet).getByText('Third-party staff')).toBeTruthy();
    expect(within(sheet).queryByRole('button', { name: /captain/i })).toBeNull();
  });

  it('says a room is empty, and offers no captain controls in a room for two', async () => {
    await open();
    const sheet = await openRoom(ROOM.A03);
    expect(within(sheet).getByText('Rooms for one or two people have no captain.')).toBeTruthy();
    expect(within(sheet).queryByRole('button', { name: 'Make Test Person Three captain' })).toBeNull();
  });
});

describe('add occupant', () => {
  it('puts a person who lives elsewhere into the room as a move: the picker names where they live, the question says so, the card changes from the answer', async () => {
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);

    await fireEvent.press(screen.getByTestId('accommodation-add-staff'));

    // The picker lists people with where they live now: a move is clear before anything is pressed.
    const row = await screen.findByTestId('accommodation-picker-row-TEST0204');
    expect(within(row).getByText(/Moves from B-12/)).toBeTruthy();
    expect(within(await screen.findByTestId('accommodation-picker-row-TEST0208')).getByText(/Not in a room yet/)).toBeTruthy();

    await fireEvent.press(row);

    // The question names both rooms and says they will be told.
    expect(await screen.findByText('Move Test Person Four to A-02?')).toBeTruthy();
    expect(screen.getByText('They leave B-12 and move into Room A-02. They will be told.')).toBeTruthy();
    await answer('Move');

    // The server's own sentence is the toast.
    expect(await screen.findByText('Test Person Four moved to Room A-02 (Block A).')).toBeTruthy();
    const [sent] = server.requests('POST /accommodation/rooms/:id/occupants');
    expect(sent.path).toBe('/accommodation/rooms/2/occupants');
    expect(sent.body).toEqual({ user_id: 204 });
    expect(sent.idempotencyKey).toBeTruthy();

    // The room from the answer is on the card. The room the person left is read again (its captain changed on the server).
    await waitFor(() => expect(within(card(ROOM.A02)).getByText('1 of 3 beds')).toBeTruthy());
    expect(within(card(ROOM.A02)).getByText('Captain')).toBeTruthy();
    // The old room's captain left (its captaincy passed on), the person was told, and the first one in the empty room became captain.
    expect(portal.told).toEqual(['captain', 'assigned', 'captain']);
    await waitFor(() => expect(overviewReads(server)).toBe(2));
    await fireEvent.press(screen.getByRole('radio', { name: 'Block B, 2 rooms' }));
    expect(await within(await screen.findByTestId(`accommodation-room-${ROOM.B12}`)).findByText('3 of 4 beds')).toBeTruthy();
  });

  it('adds a person who has no room without reading the whole overview again', async () => {
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);

    await fireEvent.press(screen.getByTestId('accommodation-add-staff'));
    await fireEvent.press(await screen.findByTestId('accommodation-picker-row-TEST0208'));
    expect(await screen.findByText('Add Test Person Eight to A-02?')).toBeTruthy();
    expect(screen.getByText('They will be told they have been given Room A-02.')).toBeTruthy();
    await answer('Add');

    expect(await screen.findByText('Test Person Eight allocated to Room A-02 (Block A).')).toBeTruthy();
    await waitFor(() => expect(within(card(ROOM.A02)).getByText('1 of 3 beds')).toBeTruthy());
    expect(overviewReads(server)).toBe(1);
  });

  it('does not offer the people who are in the room already', async () => {
    await open();
    await openRoom(ROOM.A01);
    await fireEvent.press(screen.getByTestId('accommodation-add-staff'));

    expect(await screen.findByTestId('accommodation-picker-row-TEST0208')).toBeTruthy();
    expect(screen.queryByTestId('accommodation-picker-row-TEST0201')).toBeNull();
    expect(screen.queryByTestId('accommodation-picker-row-TEST0202')).toBeNull();
  });

  it('sends nothing when the question is answered with Cancel', async () => {
    const { server } = await open();
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);
    await fireEvent.press(screen.getByTestId('accommodation-add-staff'));
    await fireEvent.press(await screen.findByTestId('accommodation-picker-row-TEST0208'));
    await answer('Cancel');

    expect(server.requests('POST /accommodation/rooms/:id/occupants')).toHaveLength(0);
    // The room sheet is back.
    expect(await screen.findByTestId('accommodation-room-sheet')).toBeTruthy();
  });

  it('adds an external guest by name, and tells nobody', async () => {
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);

    await fireEvent.press(screen.getByTestId('accommodation-add-guest'));
    await fireEvent.changeText(await screen.findByTestId('accommodation-guest-field'), '  Test Plumber ');
    await fireEvent.press(screen.getByTestId('accommodation-guest-save'));

    expect(await screen.findByText('Test Plumber (external) allocated to Room A-02 (Block A).')).toBeTruthy();
    expect(server.requests('POST /accommodation/rooms/:id/occupants')[0].body).toEqual({ guest_name: 'Test Plumber' });
    await waitFor(() => expect(within(card(ROOM.A02)).getByText('1 of 3 beds')).toBeTruthy());
    expect(portal.told).toEqual([]);
  });

  it('asks for the guest\'s name before it sends anything', async () => {
    const { server } = await open();
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);
    await fireEvent.press(screen.getByTestId('accommodation-add-guest'));
    await fireEvent.changeText(await screen.findByTestId('accommodation-guest-field'), '   ');
    await fireEvent.press(screen.getByTestId('accommodation-guest-save'));

    expect(await screen.findByText("Enter the guest's name.")).toBeTruthy();
    expect(server.requests('POST /accommodation/rooms/:id/occupants')).toHaveLength(0);
  });

  it('shows the server\'s sentence when a room is full, and reads the overview again because the screen was out of date', async () => {
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    // Another phone fills A-02 after this one loaded it.
    for (const who of [[208, 'TEST0208', 'Test Person Eight'], [209, 'TEST0209', 'Test Person Nine'], [210, 'TEST0210', 'Test Person Ten']] as const) {
      portal.rooms[1].occupants.push({ assignment_id: 9000 + who[0], user_id: who[0], staff_id: who[1], name: who[2], department: 'Test Spa', is_captain: false, is_guest: false });
    }
    expect(within(card(ROOM.A02)).getByText('0 of 3 beds')).toBeTruthy();
    await openRoom(ROOM.A02);

    await fireEvent.press(screen.getByTestId('accommodation-add-guest'));
    await fireEvent.changeText(await screen.findByTestId('accommodation-guest-field'), 'Test Plumber');
    await fireEvent.press(screen.getByTestId('accommodation-guest-save'));

    expect(await screen.findByText('Room A-02 (Block A) is already full (3 share).')).toBeTruthy();
    // Nothing was added, and the card now says what is true.
    await waitFor(() => expect(within(card(ROOM.A02)).getByText('Full · 3 of 3 beds')).toBeTruthy());
    expect(overviewReads(server)).toBe(2);
    expect(server.requests('POST /accommodation/rooms/:id/occupants')).toHaveLength(1);
  });

  it('refuses a duplicate guest with the server\'s sentence and keeps the form open', async () => {
    await open();
    await fireEvent.press(await screen.findByRole('radio', { name: 'Block B, 2 rooms' }));
    await openRoom(ROOM.B13);
    await fireEvent.press(screen.getByTestId('accommodation-add-guest'));
    await fireEvent.changeText(await screen.findByTestId('accommodation-guest-field'), 'test contractor');
    await fireEvent.press(screen.getByTestId('accommodation-guest-save'));

    expect(await screen.findByText('"test contractor" is already in Room B-13 (Block B).')).toBeTruthy();
    expect(screen.getByTestId('accommodation-guest-field')).toBeTruthy();
  });

  it("puts the server's sentence about the name under the guest name field", async () => {
    const portal = accommodationPortal();
    await open(portal);
    await openRoom(ROOM.A02);
    await fireEvent.press(screen.getByTestId('accommodation-add-guest'));
    const sentence = 'The guest name must not be greater than 100 characters.';
    portal.server.post('/accommodation/rooms/:id/occupants', apiError('validation_failed', sentence, 422, { fields: { guest_name: [sentence] } }));
    await fireEvent.changeText(await screen.findByTestId('accommodation-guest-field'), 'Test Plumber');
    await fireEvent.press(screen.getByTestId('accommodation-guest-save'));

    await waitFor(() => expect(screen.getByTestId('accommodation-guest-field').props.accessibilityHint).toBe(sentence));
    expect(screen.getAllByText(sentence).length).toBeGreaterThanOrEqual(2);
  });

  it('says when the server cut the list of people, so that nobody is thought missing', async () => {
    const portal = accommodationPortal();
    // The server lists at most 50 people and says how many matched before the cut.
    const listed = Array.from({ length: 50 }, (_, index) => ({
      id: 300 + index,
      staff_id: `TEST03${String(index).padStart(2, '0')}`,
      name: `Test Picker ${index}`,
      department: 'Test Kitchen',
      position: null,
      current_room: null,
      current_room_id: null,
    }));
    portal.server.get('/accommodation/assignable-users', () => ok(listed, { total: 73 }));
    await open(portal);
    await openRoom(ROOM.A02);

    await fireEvent.press(screen.getByTestId('accommodation-add-staff'));

    expect(await screen.findByTestId('accommodation-picker-row-TEST0300')).toBeTruthy();
    expect(screen.getByText('To Room A-02, Block A · 73 people match. Type more to narrow the list.')).toBeTruthy();
    expect(screen.queryByTestId('accommodation-picker-row-TEST0349')).toBeTruthy();
  });

  it('says nothing about a cut when everyone who matched is listed', async () => {
    await open();
    await openRoom(ROOM.A02);
    await fireEvent.press(screen.getByTestId('accommodation-add-staff'));

    expect(await screen.findByTestId('accommodation-picker-row-TEST0208')).toBeTruthy();
    expect(screen.getByText('To Room A-02, Block A')).toBeTruthy();
    expect(screen.queryByText(/people match/)).toBeNull();
  });
});

describe('sending a write again after its answer was lost', () => {
  // The server made the change, but its answer never reached the phone. The next press sends the same Idempotency-Key, and the
  // server answers with its first answer instead of doing the write again (plan section 5.5).

  it('sends a photo again under the same key, so the server stores it once', async () => {
    pick.mockResolvedValue(PICKED);
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);
    server.dropResponse({ match: 'POST /accommodation/rooms/:id/photos' });

    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose from library' }));
    expect(await screen.findByText(NO_ANSWER)).toBeTruthy();
    expect(await screen.findByText('Upload failed')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('accommodation-photos-retry'));

    expect(await screen.findByText('Photo added to Room A-02 (Block A), visible for 1 week.')).toBeTruthy();
    const sent = server.requests('POST /accommodation/rooms/:id/photos');
    expect(sent).toHaveLength(2);
    expect(sent[1].idempotencyKey).toBe(sent[0].idempotencyKey);
    expect(sent.map((request) => request.replayed)).toEqual([false, true]);
    // The route ran once: the room has one new photo, not two.
    expect(server.applied('POST /accommodation/rooms/:id/photos')).toHaveLength(1);
    expect(portal.rooms[1].photos).toHaveLength(1);
  });

  it('sends Make captain again under the same key, so the room is told once', async () => {
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A01);
    server.dropResponse({ match: 'PUT /accommodation/rooms/:id/leader' });

    await fireEvent.press(screen.getByRole('button', { name: 'Make Test Person Two captain' }));
    await answer('Make captain');
    expect(await screen.findByText(NO_ANSWER)).toBeTruthy();
    expect(portal.told).toEqual(['captain']);

    // Nothing came back, so the card still shows the old captain and the button is there to press again.
    await fireEvent.press(screen.getByRole('button', { name: 'Make Test Person Two captain' }));
    await answer('Make captain');

    expect(await screen.findByText('Test Person Two is now the captain of Room A-01 (Block A).')).toBeTruthy();
    const sent = server.requests('PUT /accommodation/rooms/:id/leader');
    expect(sent).toHaveLength(2);
    expect(sent[1].idempotencyKey).toBe(sent[0].idempotencyKey);
    expect(sent.map((request) => request.replayed)).toEqual([false, true]);
    expect(portal.told).toEqual(['captain']);
  });

  it('sends a new key once another change to the room went through, so an old answer is never replayed over it', async () => {
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A01);
    // Make captain goes through on the server, but its answer is lost: the screen still shows the old captain.
    server.dropResponse({ match: 'PUT /accommodation/rooms/:id/leader' });
    await fireEvent.press(screen.getByRole('button', { name: 'Make Test Person Two captain' }));
    await answer('Make captain');
    expect(await screen.findByText(NO_ANSWER)).toBeTruthy();

    // Another change to the same room goes through in between: the room has no captain now.
    await fireEvent.press(screen.getByRole('button', { name: 'Remove Test Person One as captain' }));
    await answer('Remove captain');
    expect(await screen.findByText('Test Person Two removed as captain of Room A-01 (Block A).')).toBeTruthy();
    expect(portal.rooms[0].occupants.some((item) => item.is_captain)).toBe(false);

    // The same press again is a new write: replaying the first answer would say "captain" while the server has none.
    await fireEvent.press(await screen.findByRole('button', { name: 'Make Test Person Two captain' }));
    await answer('Make captain');

    expect(await screen.findByText('Test Person Two is now the captain of Room A-01 (Block A).')).toBeTruthy();
    const sent = server.requests('PUT /accommodation/rooms/:id/leader');
    expect(sent).toHaveLength(2);
    expect(sent[1].idempotencyKey).not.toBe(sent[0].idempotencyKey);
    expect(sent.map((request) => request.replayed)).toEqual([false, false]);
    expect(server.applied('PUT /accommodation/rooms/:id/leader')).toHaveLength(2);
    expect(portal.rooms[0].occupants.find((item) => item.is_captain)?.name).toBe('Test Person Two');
  });

  it('keeps the key of a lost photo when the room changes, and reads the rooms again after the replayed answer', async () => {
    pick.mockResolvedValue(PICKED);
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);
    server.dropResponse({ match: 'POST /accommodation/rooms/:id/photos' });
    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose from library' }));
    expect(await screen.findByText('Upload failed')).toBeTruthy();

    // The room is flagged in between.
    await fireEvent.press(screen.getByTestId('accommodation-flag'));
    await fireEvent.press(await screen.findByTestId('accommodation-flag-preset-deep-cleaning'));
    await fireEvent.press(screen.getByTestId('accommodation-flag-save'));
    expect(await screen.findByText('Room A-02 (Block A) flagged: Deep cleaning')).toBeTruthy();
    expect(overviewReads(server)).toBe(1);

    await fireEvent.press(await screen.findByTestId('accommodation-photos-retry'));

    expect(await screen.findByText('Photo added to Room A-02 (Block A), visible for 1 week.')).toBeTruthy();
    const sent = server.requests('POST /accommodation/rooms/:id/photos');
    expect(sent[1].idempotencyKey).toBe(sent[0].idempotencyKey);
    expect(server.applied('POST /accommodation/rooms/:id/photos')).toHaveLength(1);
    // The replayed room is the room before its flag: the rooms are read again, and the card keeps the flag.
    await waitFor(() => expect(overviewReads(server)).toBe(2));
    await waitFor(() => expect(within(card(ROOM.A02)).getByText('Deep cleaning')).toBeTruthy());
  });

  it('uses a new key once the server has refused, so an old refusal is not brought back for a new try', async () => {
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A01);
    server.failNext(apiError('validation_failed', 'That occupant is not in this room.', 422), { match: 'PUT /accommodation/rooms/:id/leader' });

    await fireEvent.press(screen.getByRole('button', { name: 'Make Test Person Two captain' }));
    await answer('Make captain');
    expect(await screen.findByText('That occupant is not in this room.')).toBeTruthy();
    const refused = server.requests('PUT /accommodation/rooms/:id/leader')[0].idempotencyKey;
    expect(refused).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Make Test Person Two captain' }));
    await answer('Make captain');

    expect(await screen.findByText('Test Person Two is now the captain of Room A-01 (Block A).')).toBeTruthy();
    const sent = server.requests('PUT /accommodation/rooms/:id/leader');
    expect(sent[1].idempotencyKey).not.toBe(refused);
    expect(sent[1].replayed).toBe(false);
  });

  it('says it could not read the answer and reads the rooms again, instead of blaming the connection', async () => {
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);
    // An answer whose room is not a room: the screen must not show it, and cannot know whether the flag was saved.
    portal.server.post('/accommodation/rooms/:id/flag', () => ok({ message: 'Flagged.', room: { id: 'room-two' } }));

    await fireEvent.press(screen.getByTestId('accommodation-flag'));
    await fireEvent.press(await screen.findByTestId('accommodation-flag-preset-deep-cleaning'));
    await fireEvent.press(screen.getByTestId('accommodation-flag-save'));

    expect(await screen.findByText(UNREADABLE)).toBeTruthy();
    await waitFor(() => expect(overviewReads(server)).toBe(2));
  });
});

describe('remove', () => {
  it('asks first, says they will be told, and updates the card from the answer', async () => {
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A01);

    await fireEvent.press(screen.getByRole('button', { name: 'Remove Test Person Two from the room' }));
    expect(await screen.findByText('Remove Test Person Two from A-01?')).toBeTruthy();
    expect(screen.getByText('They will be told.')).toBeTruthy();
    await answer('Remove');

    expect(await screen.findByText('Test Person Two removed from Room A-01 (Block A).')).toBeTruthy();
    expect(server.requests('DELETE /accommodation/assignments/:id')).toHaveLength(1);
    await waitFor(() => expect(within(card(ROOM.A01)).getByText('1 of 3 beds')).toBeTruthy());
    expect(overviewReads(server)).toBe(1);
    expect(portal.told).toEqual(['removed']);
  });

  it('says that the captaincy passes on when the captain is removed', async () => {
    await open();
    await openRoom(ROOM.A01);
    await fireEvent.press(screen.getByRole('button', { name: 'Remove Test Person One from the room' }));
    expect(await screen.findByText(/The captain role passes to whoever has lived here longest/)).toBeTruthy();
  });
});

describe('captains', () => {
  it('makes someone captain after saying they will be told', async () => {
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A01);

    await fireEvent.press(screen.getByRole('button', { name: 'Make Test Person Two captain' }));
    expect(await screen.findByText('Make Test Person Two captain of A-01?')).toBeTruthy();
    expect(screen.getByText('They will be told, and so will their roommates.')).toBeTruthy();
    await answer('Make captain');

    expect(await screen.findByText('Test Person Two is now the captain of Room A-01 (Block A).')).toBeTruthy();
    const [sent] = server.requests('PUT /accommodation/rooms/:id/leader');
    expect(sent.path).toBe('/accommodation/rooms/1/leader');
    expect(sent.body).toEqual({ assignment_id: portal.rooms[0].occupants[1].assignment_id });
    expect(sent.idempotencyKey).toBeTruthy();
    // The card shows the new captain, and the overview was not read again.
    await waitFor(() => expect(within(card(ROOM.A01)).getByText('Test Person Two')).toBeTruthy());
    expect(overviewReads(server)).toBe(1);
  });

  it('removes the captain after asking', async () => {
    const { server } = await open();
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A01);

    await fireEvent.press(screen.getByRole('button', { name: 'Remove Test Person One as captain' }));
    expect(await screen.findByText('Remove Test Person One as captain?')).toBeTruthy();
    await answer('Remove captain');

    expect(await screen.findByText('Test Person One removed as captain of Room A-01 (Block A).')).toBeTruthy();
    expect(server.requests('DELETE /accommodation/rooms/:id/leader')).toHaveLength(1);
    await waitFor(() => expect(within(card(ROOM.A01)).queryByText('Captain')).toBeNull());
  });

  it('shows the server\'s refusal when a captain is made in a room that has no captains', async () => {
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A01);
    // Another phone exempts the room after this one loaded it.
    portal.rooms[0].captain_exempt = true;

    await fireEvent.press(screen.getByRole('button', { name: 'Make Test Person Two captain' }));
    await answer('Make captain');

    expect(await screen.findByText('1-2 share rooms do not have captains.')).toBeTruthy();
    await waitFor(() => expect(overviewReads(server)).toBe(2));
  });
});

describe('flag', () => {
  it('sets a label from the quick labels and saves it', async () => {
    const { server } = await open();
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);

    await fireEvent.press(screen.getByTestId('accommodation-flag'));
    await fireEvent.press(await screen.findByTestId('accommodation-flag-preset-deep-cleaning'));
    expect(screen.getByTestId('accommodation-flag-field').props.value).toBe('Deep cleaning');
    await fireEvent.press(screen.getByTestId('accommodation-flag-save'));

    expect(await screen.findByText('Room A-02 (Block A) flagged: Deep cleaning')).toBeTruthy();
    expect(server.requests('POST /accommodation/rooms/:id/flag')[0].body).toEqual({ flag_label: 'Deep cleaning' });
    await waitFor(() => expect(within(card(ROOM.A02)).getByText('Deep cleaning')).toBeTruthy());
    expect(overviewReads(server)).toBe(1);
  });

  it('removes a flag', async () => {
    const { server } = await open();
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A01);

    await fireEvent.press(screen.getByTestId('accommodation-flag'));
    expect(screen.getByTestId('accommodation-flag-field').props.value).toBe('Needs maintenance');
    await fireEvent.press(await screen.findByTestId('accommodation-flag-remove'));

    expect(await screen.findByText('Flag removed from Room A-01 (Block A).')).toBeTruthy();
    expect(server.requests('POST /accommodation/rooms/:id/flag')[0].body).toEqual({ flag_label: null });
    await waitFor(() => expect(within(card(ROOM.A01)).queryByText('Needs maintenance')).toBeNull());
  });

  it('will not save a blank label', async () => {
    await open();
    await openRoom(ROOM.A02);
    await fireEvent.press(screen.getByTestId('accommodation-flag'));
    expect((await screen.findByTestId('accommodation-flag-save')).props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('edit', () => {
  it('changes the number, beds and notes, and the exemption from the captain rotation', async () => {
    const { server } = await open();
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);

    await fireEvent.press(screen.getByTestId('accommodation-edit'));
    await fireEvent.changeText(await screen.findByTestId('accommodation-room-number-field'), ' A-22 ');
    await fireEvent.press(screen.getByRole('button', { name: 'One more Beds' }));
    await fireEvent.changeText(screen.getByTestId('accommodation-room-notes-field'), 'New paint');
    await fireEvent.press(screen.getByTestId('accommodation-captain-exempt'));
    await fireEvent.press(screen.getByTestId('accommodation-room-save'));

    expect(await screen.findByText('Room A-22 updated.')).toBeTruthy();
    expect(server.requests('PATCH /accommodation/rooms/:id')[0].body).toEqual({ room_number: 'A-22', capacity: 4, notes: 'New paint', captain_exempt: true });
    await waitFor(() => expect(within(card(ROOM.A02)).getByText('A-22')).toBeTruthy());
    expect(within(card(ROOM.A02)).getByText('0 of 4 beds')).toBeTruthy();
    expect(overviewReads(server)).toBe(1);
  });

  it('will not take fewer beds than there are people', async () => {
    await open();
    await openRoom(ROOM.A01);
    await fireEvent.press(screen.getByTestId('accommodation-edit'));
    await screen.findByTestId('accommodation-room-number-field');

    expect(screen.getByText('At least 2: 2 people live here.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'One less Beds' }));
    expect(screen.getByRole('button', { name: 'One less Beds' }).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('shows the server\'s sentence when the number is already taken', async () => {
    const portal = accommodationPortal();
    await open(portal);
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);
    await fireEvent.press(screen.getByTestId('accommodation-edit'));
    portal.server.patch('/accommodation/rooms/:id', apiError('validation_failed', 'The room number has already been taken.', 422, { fields: { room_number: ['The room number has already been taken.'] } }));
    await fireEvent.changeText(await screen.findByTestId('accommodation-room-number-field'), 'A-01');
    await fireEvent.press(screen.getByTestId('accommodation-room-save'));

    // The toast says it, and so does the line under the Room number field, which stays open with the number in it.
    expect((await screen.findAllByText('The room number has already been taken.')).length).toBeGreaterThanOrEqual(2);
    const number = screen.getByTestId('accommodation-room-number-field');
    expect(number.props.accessibilityHint).toBe('The room number has already been taken.');
    expect(number.props.value).toBe('A-01');
  });
});

describe('delete room', () => {
  it('asks first, then removes an empty room from the grid and the numbers', async () => {
    const { server } = await open();
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);

    await fireEvent.press(screen.getByTestId('accommodation-delete'));
    expect(await screen.findByText('Delete A-02?')).toBeTruthy();
    await answer('Delete room');

    expect(await screen.findByText('Room A-02 removed from Block A.')).toBeTruthy();
    expect(server.requests('DELETE /accommodation/rooms/:id')).toHaveLength(1);
    await waitFor(() => expect(screen.queryByTestId(`accommodation-room-${ROOM.A02}`)).toBeNull());
    expect(within(screen.getByTestId('accommodation-stats')).getByLabelText('Rooms: 2.')).toBeTruthy();
    // The sheet host keeps a closing sheet on screen for its exit (400 ms), so the sheet is waited for like the card.
    await waitFor(() => expect(screen.queryByTestId('accommodation-room-sheet')).toBeNull());
    expect(overviewReads(server)).toBe(1);
  });

  it('is off while people live in the room, and says why', async () => {
    await open();
    await openRoom(ROOM.A01);
    expect(screen.getByTestId('accommodation-delete').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('Move the occupants out before deleting this room.')).toBeTruthy();
  });
});

describe('photos', () => {
  it('shows each photo with who sent it, when, and in how many days it expires', async () => {
    await open();
    await openRoom(ROOM.A01);

    expect(await screen.findByText('Test Manager · 23 Nov, 14:05 · expires in 5 days')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add photo' })).toBeTruthy();
  });

  it('loads a room photo that is a path on the portal with the Authorization header, and one on another host with none', async () => {
    const portal = accommodationPortal();
    // The portal answers an address; it may be a path on the portal itself, or a file on another host.
    portal.rooms[0].photos = [
      { ...portal.rooms[0].photos[0], id: 11, url: 'uploads/accommodation/test-room-1.jpg' },
      { ...portal.rooms[0].photos[0], id: 12, url: 'https://i.ibb.co/abc123/test-room-2.jpg' },
    ];
    const { app } = await open(portal);
    await openRoom(ROOM.A01);

    await waitFor(() => expect(screen.getAllByTestId('accommodation-photos-image', { includeHiddenElements: true }).length).toBe(2));
    const images = screen.getAllByTestId('accommodation-photos-image', { includeHiddenElements: true });
    expect(images[0]?.props.source).toEqual({
      uri: `${env.webBase}/uploads/accommodation/test-room-1.jpg`,
      headers: expect.objectContaining({ Authorization: `Bearer ${app.token}` }),
    });
    expect(images[1]?.props.source).toEqual({ uri: 'https://i.ibb.co/abc123/test-room-2.jpg' });
  });

  it('sends a photo from the library as a multipart "photo" and shows the room from the answer', async () => {
    pick.mockResolvedValue(PICKED);
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);

    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose from library' }));

    expect(await screen.findByText('Photo added to Room A-02 (Block A), visible for 1 week.')).toBeTruthy();
    const [sent] = server.requests('POST /accommodation/rooms/:id/photos');
    expect(sent.path).toBe('/accommodation/rooms/2/photos');
    expect(portal.uploads).toEqual([['photo']]);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Test Manager · 24 Nov, 09:30 · expires in 7 days')).toBeTruthy();
    expect(overviewReads(server)).toBe(1);
  });

  it('refuses a photo larger than 5 MB with a clear sentence, before anything is sent', async () => {
    pick.mockResolvedValue({ ...PICKED, size: 6 * 1024 * 1024 + 300_000 });
    const { server } = await open();
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);

    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose from library' }));

    expect(await screen.findByText('That photo is too large (6.3 MB). Photos can be up to 5 MB.')).toBeTruthy();
    expect(server.requests('POST /accommodation/rooms/:id/photos')).toHaveLength(0);
    // No tile was made for it.
    expect(screen.queryByText('Uploading')).toBeNull();
  });

  it('asks the picker for nothing above 5 MB: the limit is passed to it', async () => {
    await open();
    await openRoom(ROOM.A02);
    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Take a photo' }));
    await waitFor(() => expect(pick).toHaveBeenCalled());
    expect(pick.mock.calls[0][0]).toMatchObject({ source: 'camera', maxBytes: 5 * 1024 * 1024 });
  });

  it('keeps a photo that failed, with Retry, and sends it again', async () => {
    pick.mockResolvedValue(PICKED);
    const { server } = await open();
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'POST /accommodation/rooms/:id/photos' });

    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose from library' }));

    expect(await screen.findByText('Upload failed')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('accommodation-photos-retry'));

    expect(await screen.findByText('Photo added to Room A-02 (Block A), visible for 1 week.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Upload failed')).toBeNull());
    expect(server.applied('POST /accommodation/rooms/:id/photos')).toHaveLength(1);
  });

  it('keeps the copy of a photo that failed while Retry is there, and deletes it when the screen closes', async () => {
    pick.mockResolvedValue(PICKED);
    const { server, app } = await open();
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A02);
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'POST /accommodation/rooms/:id/photos' });

    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose from library' }));
    expect(await screen.findByText('Upload failed')).toBeTruthy();
    expect(discard).not.toHaveBeenCalledWith(PICKED.uri);

    await app.unmount();

    // Nobody can press Retry any more, and nothing of this module stays on the phone.
    expect(discard).toHaveBeenCalledWith(PICKED.uri);
  });

  it('deletes a photo after asking', async () => {
    const { server } = await open();
    await screen.findByTestId('accommodation-grid');
    await openRoom(ROOM.A01);

    await fireEvent.press(screen.getByRole('button', { name: 'Remove photo 1' }));
    await answer('Remove');

    expect(await screen.findByText('Photo removed.')).toBeTruthy();
    expect(server.requests('DELETE /accommodation/photos/:id')).toHaveLength(1);
    await waitFor(() => expect(screen.queryByText('Test Manager · 23 Nov, 14:05 · expires in 5 days')).toBeNull());
  });
});

describe('rotate captains and export', () => {
  it('keeps Rotate captains in the "•••" menu behind a question, shows the server\'s sentence, and reads the rooms again', async () => {
    const portal = accommodationPortal();
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');

    await fireEvent.press(screen.getByRole('button', { name: 'More actions' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Rotate captains now' }));
    expect(await screen.findByText('Rotate captains now?')).toBeTruthy();
    expect(screen.getByText(/The new captains and their roommates will be told/)).toBeTruthy();
    expect(server.requests('POST /accommodation/rotate-leaders')).toHaveLength(0);
    await answer('Rotate captains');

    expect(await screen.findByText('Captains rotated for 2 room(s).')).toBeTruthy();
    expect(server.requests('POST /accommodation/rotate-leaders')[0].idempotencyKey).toBeTruthy();
    // The answer is a sentence only, so the rooms are read again: A-01 has a new captain.
    await waitFor(() => expect(overviewReads(server)).toBe(2));
    await waitFor(() => expect(within(card(ROOM.A01)).getByText('Test Person Two')).toBeTruthy());
  });

  it('shows that the rotation is running, and a second try sends nothing and says why', async () => {
    const portal = accommodationPortal();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    portal.server.post('/accommodation/rotate-leaders', async () => {
      await held;
      return ok({ message: 'Captains rotated for 2 room(s).' });
    });
    const { server } = await open(portal);
    await screen.findByTestId('accommodation-grid');
    await fireEvent.press(screen.getByRole('button', { name: 'More actions' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Rotate captains now' }));
    await answer('Rotate captains');

    // The answer is held: the screen says the rotation is out.
    expect(await screen.findByTestId('accommodation-rotating')).toBeTruthy();
    expect(server.requests('POST /accommodation/rotate-leaders')).toHaveLength(1);

    // The menu again: the action says what is happening and cannot be chosen, and nothing is asked or sent.
    await fireEvent.press(screen.getByRole('button', { name: 'More actions' }));
    const again = await screen.findByRole('button', { name: 'Rotating captains...' });
    expect(again.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('Captains are being rotated now.')).toBeTruthy();
    await fireEvent.press(again);
    expect(screen.queryByText('Rotate captains now?')).toBeNull();
    expect(server.requests('POST /accommodation/rotate-leaders')).toHaveLength(1);
    await answer('Cancel');

    await act(async () => {
      release();
    });
    expect(await screen.findByText('Captains rotated for 2 room(s).')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('accommodation-rotating')).toBeNull());
    expect(server.requests('POST /accommodation/rotate-leaders')).toHaveLength(1);
  });

  it('does nothing when the question is answered with Cancel', async () => {
    const { server } = await open();
    await screen.findByTestId('accommodation-grid');
    await fireEvent.press(screen.getByRole('button', { name: 'More actions' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Rotate captains now' }));
    await answer('Cancel');

    expect(server.requests('POST /accommodation/rotate-leaders')).toHaveLength(0);
  });

  it('downloads the Excel file with the person\'s own token', async () => {
    await open();
    await screen.findByTestId('accommodation-grid');

    await fireEvent.press(screen.getByRole('button', { name: 'Export to Excel' }));

    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download.mock.calls[0][0]).toMatchObject({
      url: '/accommodation/export',
      fileName: 'Accommodation.xlsx',
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  });

  it('opens New room from the "+" button on the block that is shown', async () => {
    const { app } = await open();
    await screen.findByTestId('accommodation-grid');
    await fireEvent.press(screen.getByRole('radio', { name: 'Block B, 2 rooms' }));
    await fireEvent.press(screen.getByRole('button', { name: 'New room' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/accommodation/new?block=B');
  });
});

describe('without a connection', () => {
  it('keeps the loaded rooms readable, says changes need a connection, and greys every control that writes', async () => {
    const { app, server } = await open();
    await screen.findByTestId('accommodation-grid');
    await app.setOnline(false);

    expect(await screen.findByText("Offline · rooms can't be changed")).toBeTruthy();
    expect(screen.getByTestId(`accommodation-room-${ROOM.A01}`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New room' }).props.accessibilityState).toMatchObject({ disabled: true });

    await openRoom(ROOM.A02);
    expect(screen.getByTestId('accommodation-add-staff').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('accommodation-flag').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('accommodation-edit').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('Photos need a connection.')).toBeTruthy();
    expect(server.requests('POST /accommodation/rooms/:id/occupants')).toHaveLength(0);
  });
});

describe('screen reader focus', () => {
  // A question is an action sheet over the room sheet. Once it has closed, focus goes back to the button that asked for it, a
  // moment after the sheet starts to leave (120 ms; plan section 10: "focus returns to the opener when a sheet closes").

  /** The writes this screen sent (the app's own sign-in writes, such as the device registration, are not counted). */
  const moduleWrites = () => lastPortal.server.requests((request) => request.method !== 'GET' && request.path.startsWith('/accommodation'));

  /** Presses a button of the room sheet, cancels the question it asks, and waits for focus to be back on that button. */
  async function askAndCancel(focus: jest.SpyInstance, press: () => Promise<void>, question: string, asked: string) {
    await press();
    expect(await screen.findByText(question)).toBeTruthy();
    await answer('Cancel');
    // The last move is the return. (A focus that moved into the question as it rose may come before it.)
    await waitFor(() => {
      const moves = focusMoves(focus);
      expect(moves[moves.length - 1]).toBe(asked);
    });
    expect(moduleWrites()).toHaveLength(0);
  }

  /** Opens the overview and a room, and lets the sheet host make its own move of focus into the room sheet first. */
  async function openSettledRoom(focus: jest.SpyInstance, id: number, title: string) {
    await open();
    await openRoom(id);
    // The sheet host moves focus into a sheet once it has risen (320 ms after it opened). Later only the questions are watched.
    await waitFor(() => expect(focusMoves(focus)).toContain(title));
    focus.mockClear();
  }

  it('goes back to the button of the occupant row that asked: Remove, Make captain and Remove captain', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    await openSettledRoom(focus, ROOM.A01, 'Room A-01');
    const one = `accommodation-occupant-${screenAssignment('Test Person One')}`;
    const two = `accommodation-occupant-${screenAssignment('Test Person Two')}`;
    const press = (name: string) => () => fireEvent.press(screen.getByRole('button', { name }));

    await askAndCancel(focus, press('Remove Test Person Two from the room'), 'Remove Test Person Two from A-01?', `${two}-remove`);
    await askAndCancel(focus, press('Make Test Person Two captain'), 'Make Test Person Two captain of A-01?', `${two}-make-captain`);
    await askAndCancel(focus, press('Remove Test Person One as captain'), 'Remove Test Person One as captain?', `${one}-remove-captain`);
  });

  it('goes back to Delete room', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    await openSettledRoom(focus, ROOM.A02, 'Room A-02');

    await askAndCancel(focus, () => fireEvent.press(screen.getByTestId('accommodation-delete')), 'Delete A-02?', 'accommodation-delete');
    // Nothing was deleted: the sheet is still open on the room.
    expect(screen.getByTestId('accommodation-delete')).toBeTruthy();
  });

  it('stays in the question about the person picked, with the room sheet back under it, and then goes back to Add occupant', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    await openSettledRoom(focus, ROOM.A02, 'Room A-02');
    await fireEvent.press(screen.getByTestId('accommodation-add-staff'));

    await fireEvent.press(await screen.findByTestId('accommodation-picker-row-TEST0204'));
    expect(await screen.findByText('Move Test Person Four to A-02?')).toBeTruthy();

    // The room sheet comes back under the question, and the sheet host moves focus into each of them once it has risen (320 ms).
    // The question is opened after the room sheet, so its move is the last one: nothing pulls focus out of it.
    await waitFor(() => expect(focusMoves(focus)).toContain('Move Test Person Four to A-02?'));
    expect(focusMoves(focus).slice(-2)).toEqual(['Room A-02', 'Move Test Person Four to A-02?']);

    await answer('Cancel');
    await waitFor(() => {
      const moves = focusMoves(focus);
      expect(moves[moves.length - 1]).toBe('accommodation-add-staff');
    });
    expect(moduleWrites()).toHaveLength(0);
  });
});

describe('the states of the screen', () => {
  it('shows a skeleton with the footprint of the screen while it loads', async () => {
    const portal = accommodationPortal();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    portal.server.get('/accommodation', async () => {
      await held;
      return { blocks: ['A'], defaults: {}, stats: {}, rooms: [] };
    });
    await open(portal);

    expect(await screen.findByTestId('accommodation-loading')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeTruthy();
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('accommodation-empty')).toBeTruthy();
  });

  it('says a block has no rooms and offers to add them', async () => {
    const portal = accommodationPortal([]);
    const { app } = await open(portal);

    expect(await screen.findByTestId('accommodation-empty')).toBeTruthy();
    expect(screen.getByText('No rooms in Block A yet')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Add rooms to this block' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/accommodation/new?block=A');
  });

  it('shows an error with "Try again" that loads the rooms when it is pressed', async () => {
    const portal = accommodationPortal();
    portal.server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /accommodation', times: 5 });
    await open(portal);

    expect(await screen.findByTestId('accommodation-error', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("Couldn't load the rooms")).toBeTruthy();
    portal.server.clearFailures();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('accommodation-grid')).toBeTruthy();
  });

  it('shows the forbidden state and asks for nothing without accommodation.access', async () => {
    const { server } = await open(accommodationPortal(), { caps: [] });

    expect(await screen.findByTestId('accommodation-forbidden')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(screen.queryByTestId('accommodation-grid')).toBeNull();
    expect(screen.queryByRole('button', { name: 'New room' })).toBeNull();
    expect(server.requests('GET /accommodation')).toHaveLength(0);
  });

  it('shows the forbidden state when the server refuses the person', async () => {
    const portal = accommodationPortal();
    portal.server.get('/accommodation', forbidden());
    await open(portal);

    expect(await screen.findByTestId('accommodation-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('accommodation-error')).toBeNull();
  });
});
