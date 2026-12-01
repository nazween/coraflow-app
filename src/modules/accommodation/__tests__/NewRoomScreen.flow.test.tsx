/**
 * The New room screen through the harness: one room or a range for a block, the server's sentence (how many were made and how
 * many already existed), the new rooms joining the list the overview has, and the refusals.
 */
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { resetNetMonitor } from '@/lib/net';
import { forbidden, renderWithApp } from '@/testing';

import { parseOverview } from '../schemas';
import { NewRoomScreen } from '../screens/NewRoomScreen';
import { accommodationPortal, type AccommodationPortal } from '../testing/portal';

const CAPS = ['accommodation.access', 'accommodation.manage', 'accommodation.menu'];

// A test renderer has no native views, so findNodeHandle finds nothing: give any ref'd view a handle (as the sheets' own tests do).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

let nodeHandle: jest.SpyInstance;
let canGoBack: jest.SpyInstance;

beforeEach(() => {
  configure({ defaultIncludeHiddenElements: true });
  resetNetMonitor();
  nodeHandle = jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  canGoBack = jest.spyOn(router, 'canGoBack').mockReturnValue(true);
});

afterEach(() => {
  nodeHandle.mockRestore();
  canGoBack.mockRestore();
});

async function open(options: { block?: string; portal?: AccommodationPortal; caps?: string[]; offline?: boolean } = {}) {
  const portal = options.portal ?? accommodationPortal();
  const app = await renderWithApp(<NewRoomScreen initialBlock={options.block} />, {
    session: 'hrHod',
    caps: options.caps ?? CAPS,
    server: portal.server,
    offline: options.offline,
  });
  return { app, portal, server: portal.server };
}

const beds = () => within(screen.getByTestId('accommodation-new-capacity'));
const cachedRooms = (app: Awaited<ReturnType<typeof open>>['app']) => {
  const page = app.client.getQueryData<{ data: ReturnType<typeof parseOverview> }>(['accommodation', 'overview']);
  return page?.data.rooms.map((room) => room.room_number) ?? [];
};

describe('one room', () => {
  it('opens on the block it was asked for, with that block\'s usual share', async () => {
    await open({ block: 'B' });

    expect(await screen.findByTestId('accommodation-new-number')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Block B' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(beds().getByText('4')).toBeTruthy();
  });

  it('makes a room, shows the server\'s sentence, puts the room into the overview and goes back', async () => {
    const { app, server } = await open({ block: 'A' });
    await waitFor(() => expect(server.requests('GET /accommodation')).toHaveLength(1));

    await fireEvent.changeText(screen.getByTestId('accommodation-new-number'), ' A-20 ');
    await fireEvent.changeText(screen.getByTestId('accommodation-new-notes'), 'Annexe');
    await fireEvent.press(screen.getByTestId('accommodation-new-save'));

    expect(await screen.findByText('Room A-20 added to Block A.')).toBeTruthy();
    const [sent] = server.requests('POST /accommodation/rooms');
    expect(sent.body).toEqual({ block: 'A', capacity: 3, room_number: 'A-20', notes: 'Annexe' });
    expect(sent.idempotencyKey).toBeTruthy();
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
    expect(cachedRooms(app)).toContain('A-20');
    // The overview was not read again: the room came from the answer.
    expect(server.requests('GET /accommodation')).toHaveLength(1);
  });

  it('asks for a number before it sends anything', async () => {
    const { server } = await open({ block: 'A' });
    await fireEvent.changeText(await screen.findByTestId('accommodation-new-number'), '   ');
    await fireEvent.press(screen.getByTestId('accommodation-new-save'));

    expect(await screen.findByText('Enter a room number.')).toBeTruthy();
    expect(server.requests('POST /accommodation/rooms')).toHaveLength(0);
  });

  it('shows the server\'s sentence when the room exists already, and stays on the form', async () => {
    const { app, server } = await open({ block: 'A' });
    await fireEvent.changeText(await screen.findByTestId('accommodation-new-number'), 'A-01');
    await fireEvent.press(screen.getByTestId('accommodation-new-save'));

    expect((await screen.findAllByText('Room A-01 already exists in Block A.')).length).toBeGreaterThan(0);
    expect(screen.getByTestId('accommodation-new-refused')).toBeTruthy();
    expect(server.applied('POST /accommodation/rooms')).toHaveLength(1);
    expect(app.router?.back).not.toHaveBeenCalled();
    expect(screen.getByTestId('accommodation-new-number').props.value).toBe('A-01');
  });

  it('sends the room again under the same key when the first answer was lost, so only one room is made', async () => {
    const { app, server } = await open({ block: 'A' });
    await waitFor(() => expect(server.requests('GET /accommodation')).toHaveLength(1));
    // The server made the room, but its answer never reached the phone.
    server.dropResponse({ match: 'POST /accommodation/rooms' });

    await fireEvent.changeText(screen.getByTestId('accommodation-new-number'), 'A-21');
    await fireEvent.press(screen.getByTestId('accommodation-new-save'));
    expect(await screen.findByText('Check your connection and try again.')).toBeTruthy();
    // The form stays, and says why, as after any failure to reach the server.
    expect(screen.getByTestId('accommodation-new-refused')).toBeTruthy();
    expect(app.router?.back).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('accommodation-new-save'));

    // The second press is answered with the first answer, so the server made the room once and the app says so.
    expect(await screen.findByText('Room A-21 added to Block A.')).toBeTruthy();
    const sent = server.requests('POST /accommodation/rooms');
    expect(sent).toHaveLength(2);
    expect(sent[1].idempotencyKey).toBe(sent[0].idempotencyKey);
    expect(sent.map((request) => request.replayed)).toEqual([false, true]);
    expect(server.applied('POST /accommodation/rooms')).toHaveLength(1);
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
    expect(cachedRooms(app).filter((number) => number === 'A-21')).toHaveLength(1);
  });

  it('uses a new key after the server refused the room, so a changed form is not answered with the old refusal', async () => {
    const { app, server } = await open({ block: 'A' });
    await fireEvent.changeText(await screen.findByTestId('accommodation-new-number'), 'A-01');
    await fireEvent.press(screen.getByTestId('accommodation-new-save'));
    await screen.findByText('Room A-01 already exists in Block A.');
    const refused = server.requests('POST /accommodation/rooms')[0].idempotencyKey;
    expect(app.router?.back).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('accommodation-new-number'), 'A-05');
    await fireEvent.press(screen.getByTestId('accommodation-new-save'));

    expect(await screen.findByText('Room A-05 added to Block A.')).toBeTruthy();
    const sent = server.requests('POST /accommodation/rooms');
    expect(sent[1].idempotencyKey).not.toBe(refused);
    expect(sent[1].replayed).toBe(false);
  });
});

describe('a range', () => {
  it('makes the rooms of a range, says how many were made and how many existed, and adds only the new ones', async () => {
    const { app, server } = await open({ block: 'B' });
    await waitFor(() => expect(server.requests('GET /accommodation')).toHaveLength(1));

    await fireEvent.press(screen.getByRole('radio', { name: 'A range' }));
    await fireEvent.changeText(screen.getByTestId('accommodation-new-from'), '12');
    await fireEvent.changeText(screen.getByTestId('accommodation-new-to'), '15');
    expect(screen.getByTestId('accommodation-new-preview').props.children).toBe('Makes B-12 to B-15, 4 rooms. Numbers that exist already are skipped.');
    await fireEvent.press(screen.getByTestId('accommodation-new-save'));

    // B-12 and B-13 exist already.
    expect(await screen.findByText('2 room(s) added to Block B, 2 already existed.')).toBeTruthy();
    const [sent] = server.requests('POST /accommodation/rooms');
    expect(sent.body).toEqual({ block: 'B', capacity: 4, bulk_from: 12, bulk_to: 15 });
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
    expect(cachedRooms(app).filter((number) => number.startsWith('B-'))).toEqual(['B-12', 'B-13', 'B-14', 'B-15']);
  });

  it('wants whole numbers, the last not below the first, before it sends anything', async () => {
    const { server } = await open({ block: 'B' });
    await fireEvent.press(await screen.findByRole('radio', { name: 'A range' }));
    await fireEvent.changeText(screen.getByTestId('accommodation-new-from'), '10');
    await fireEvent.changeText(screen.getByTestId('accommodation-new-to'), '4');
    await fireEvent.press(screen.getByTestId('accommodation-new-save'));

    expect(await screen.findByText('The last number must be the same as the first or higher.')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('accommodation-new-from'), '');
    await fireEvent.press(screen.getByTestId('accommodation-new-save'));
    expect((await screen.findAllByText('Use a whole number from 1 to 200.')).length).toBeGreaterThan(0);
    expect(server.requests('POST /accommodation/rooms')).toHaveLength(0);
  });
});

describe('the beds', () => {
  it('follow the block until the person chooses a number, then stay', async () => {
    await open({ block: 'A' });
    expect(await screen.findByTestId('accommodation-new-number')).toBeTruthy();
    expect(beds().getByText('3')).toBeTruthy();

    await fireEvent.press(screen.getByRole('radio', { name: 'Block C' }));
    expect(beds().getByText('2')).toBeTruthy();

    await fireEvent.press(beds().getByRole('button', { name: 'One more Beds' }));
    expect(beds().getByText('3')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Block B' }));
    expect(beds().getByText('3')).toBeTruthy();
  });

  it('are sent as chosen', async () => {
    const { server } = await open({ block: 'C' });
    await fireEvent.changeText(await screen.findByTestId('accommodation-new-number'), 'C-09');
    await fireEvent.press(beds().getByRole('button', { name: 'One more Beds' }));
    await fireEvent.press(screen.getByTestId('accommodation-new-save'));

    await screen.findByText('Room C-09 added to Block C.');
    expect(server.requests('POST /accommodation/rooms')[0].body).toMatchObject({ block: 'C', capacity: 3, room_number: 'C-09' });
  });
});

describe('the states of the screen', () => {
  it('shows the forbidden state without accommodation.access', async () => {
    const { server } = await open({ caps: [] });

    expect(await screen.findByTestId('accommodation-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('accommodation-new-save')).toBeNull();
    expect(server.requests('GET /accommodation')).toHaveLength(0);
  });

  it('shows the forbidden state when the server refuses the person', async () => {
    const portal = accommodationPortal();
    portal.server.get('/accommodation', forbidden());
    await open({ portal });

    expect(await screen.findByTestId('accommodation-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('accommodation-new-save')).toBeNull();
  });

  it('says rooms can\'t be added while offline, and greys the button', async () => {
    const { app, server } = await open({ block: 'A' });
    await screen.findByTestId('accommodation-new-number');
    await app.setOnline(false);

    expect(await screen.findByText("Offline · rooms can't be added")).toBeTruthy();
    expect(screen.getByTestId('accommodation-new-save').props.accessibilityState).toMatchObject({ disabled: true });
    expect(server.requests('POST /accommodation/rooms')).toHaveLength(0);
  });
});
