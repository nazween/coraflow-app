/**
 * My Room through the harness (wave C plan section 9, parity row ACC-14): the stand-in portal answers `GET /me/room`, the real
 * screen, the real kit. One group per promise: a room with a captain, the person as this week's captain, a room without captains,
 * a person without a room, the marks on a row, the photos and the full-screen view, and the states of a screen (loading, error,
 * offline, forbidden). Made-up people only.
 */
import { StyleSheet } from 'react-native';
import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { formatTime } from '@/lib/format';
import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, createTestQueryClient, forbidden, ok } from '@/testing';

import { CAPTAIN_DUTY, captainDutyLine } from '../format';
import { MY_ROOM_KEY } from '../keys';
import { MyRoomScreen } from '../screens/MyRoomScreen';
import { focusAfterClosing } from '../testing/focus';
import { MY_ROOM } from '../testing/model';
import { openRoom } from '../testing/open';
import {
  CAPTAIN,
  GUEST,
  ME,
  PHOTO_URLS,
  WEEK,
  answer,
  iAmCaptainAnswer,
  roomAnswer,
  twoShareAnswer,
  type WirePhoto,
} from '../testing/portal';

beforeEach(() => resetNetMonitor());

const MINUTE = 60 * 1000;
const HIDDEN = { includeHiddenElements: true } as const;
const hero = () => screen.findByTestId('my-room-hero');
const rowIds = () => screen.queryAllByTestId(/^my-room-mate-\d+$/).map((node) => node.props.testID as string);
const tileIds = () => screen.queryAllByTestId(/^my-room-photo-\d+$/).map((node) => node.props.testID as string);
/** What a pull to refresh does (the RefreshControl of the screen's scroll view). */
const refresh = () => screen.getByTestId('screen-scroll').props.refreshControl.props.onRefresh();
const refreshing = () => screen.getByTestId('screen-scroll').props.refreshControl.props.refreshing;

/** A portal whose answer a test changes between calls. */
function changing() {
  const state = { room: roomAnswer() };
  const server = createFakeServer();
  server.get('/me/room', () => ok({ room: state.room }));
  return { state, server };
}

/** What the shell's focus manager does when the app goes to the background and returns: the room is read again. */
async function refocus(): Promise<void> {
  await act(async () => {
    focusManager.setFocused(false);
  });
  await act(async () => {
    focusManager.setFocused(true);
  });
}

/** A client that already holds a copy of the room, fetched `age` milliseconds ago. */
function primed(age: number) {
  const client = createTestQueryClient();
  const stamp = Date.now() - age;
  client.setQueryData(MY_ROOM_KEY, { data: MY_ROOM, meta: {} }, { updatedAt: stamp });
  return { client, stamp };
}

describe('a room with a captain', () => {
  it('shows the room large in the display face, and the block and how many share', async () => {
    await openRoom();

    expect(await hero()).toBeTruthy();
    const label = screen.getByTestId('my-room-label');
    expect(label.props.children).toBe('Room A-07');
    // The numerals role of the display face: 40 pt, and it grows no further than 1.3.
    expect(StyleSheet.flatten(label.props.style).fontSize).toBe(40);
    expect(label.props.maxFontSizeMultiplier).toBe(1.3);
    expect(screen.getByTestId('my-room-share').props.children).toBe('Block A · 3 share');
    expect(screen.getByText('Your room')).toBeTruthy();
    // A screen reader gets the whole room in one line.
    expect(screen.getByLabelText('Room A-07, Block A, 3 share')).toBeTruthy();
  });

  it("says who this week's captain is, what the captain does and which week it is", async () => {
    await openRoom();
    await hero();

    const captain = screen.getByTestId('my-room-captain');
    expect(within(captain).getByText("Test Person 0001 is this week's captain")).toBeTruthy();
    expect(within(captain).getByText(`${CAPTAIN_DUTY} · ${WEEK}`)).toBeTruthy();
    // The badge is a word next to its icon.
    expect(within(captain).getByText('Captain')).toBeTruthy();
    expect(screen.queryByText("You are this week's captain")).toBeNull();
  });

  it('names the week in which the copy on screen was read, so the line follows the captain when the room is read again', async () => {
    const DAY = 24 * 60 * 60 * 1000;
    // A copy read eight days ago: that is always an earlier week than today.
    const savedAt = Date.now() - 8 * DAY;
    expect(captainDutyLine(savedAt)).not.toBe(captainDutyLine());
    const client = createTestQueryClient();
    client.setQueryData(MY_ROOM_KEY, { data: MY_ROOM, meta: {} }, { updatedAt: savedAt });
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });

    // The screen as its route renders it: no fixed clock.
    const { server } = await openRoom({ client, hold }, <MyRoomScreen />);

    // The saved copy shows with its own week until the answer of today arrives.
    expect(await screen.findByText(captainDutyLine(savedAt))).toBeTruthy();
    expect(screen.queryByText(captainDutyLine())).toBeNull();

    release();

    expect(await screen.findByText(captainDutyLine())).toBeTruthy();
    expect(screen.queryByText(captainDutyLine(savedAt))).toBeNull();
    expect(server.requests('GET /me/room')).toHaveLength(1);
  });

  it('lists everybody in the room in the order of the server, the captain first, with the department under the name', async () => {
    await openRoom();
    await hero();

    expect(rowIds()).toEqual(['my-room-mate-0', 'my-room-mate-1', 'my-room-mate-2']);
    const [first, second, third] = rowIds().map((id) => screen.getByTestId(id));
    expect(within(first).getByText(CAPTAIN)).toBeTruthy();
    expect(within(first).getByText('Kitchen')).toBeTruthy();
    expect(within(second).getByText(ME)).toBeTruthy();
    expect(within(second).getByText('Laundry')).toBeTruthy();
    expect(within(third).getByText(GUEST)).toBeTruthy();
    // A guest has no department, so no second line is drawn.
    expect(within(third).queryByText('Laundry')).toBeNull();
  });

  it('reads the room once, from GET /me/room, with the person’s own token', async () => {
    const { app, server } = await openRoom();
    await hero();

    const sent = server.requests('GET /me/room');
    expect(sent).toHaveLength(1);
    expect(sent[0].bearer).toBe(app.token);
  });

  it('reads a row as one sentence for a screen reader: the name, the marks, the department', async () => {
    await openRoom();
    await hero();

    expect(screen.getByLabelText(`${CAPTAIN}, Kitchen, captain`)).toBeTruthy();
    expect(screen.getByLabelText(`${ME}, you, Laundry`)).toBeTruthy();
    expect(screen.getByLabelText(`${GUEST}, external`)).toBeTruthy();
  });

  it('shows a flag on the room and the room’s note, as the website does', async () => {
    await openRoom({ room: roomAnswer({ notes: 'Sea view, near the water tanks', flag_label: 'Needs repair' }) });

    expect(await hero()).toBeTruthy();
    const flag = screen.getByTestId('my-room-flag');
    expect(within(flag).getByText('Needs repair')).toBeTruthy();
    expect(screen.getByLabelText('Room flag: Needs repair')).toBeTruthy();
    expect(within(screen.getByTestId('my-room-notes')).getByText('Sea view, near the water tanks')).toBeTruthy();
  });

  it('draws no flag and no note when the room has none', async () => {
    await openRoom();

    expect(await hero()).toBeTruthy();
    expect(screen.queryByTestId('my-room-flag')).toBeNull();
    expect(screen.queryByTestId('my-room-notes')).toBeNull();
  });
});

describe("the person is this week's captain", () => {
  it('says “You are this week’s captain”, and their own row carries both marks', async () => {
    await openRoom({ room: iAmCaptainAnswer() });
    await hero();

    const captain = screen.getByTestId('my-room-captain');
    expect(within(captain).getByText("You are this week's captain")).toBeTruthy();
    expect(within(captain).queryByText(CAPTAIN)).toBeNull();

    const mine = screen.getByTestId('my-room-mate-0');
    expect(within(mine).getByText(ME)).toBeTruthy();
    expect(within(mine).getByText('You')).toBeTruthy();
    expect(within(mine).getByText('Captain')).toBeTruthy();
    expect(screen.getByLabelText(`${ME}, you, Laundry, captain`)).toBeTruthy();
    // Exactly one row says "You".
    expect(screen.getAllByText('You')).toHaveLength(1);
  });
});

describe('a room without captains', () => {
  it('draws no captain block for a room of two: no row, and no mark on anybody', async () => {
    await openRoom({ room: twoShareAnswer() });
    await hero();

    expect(screen.getByTestId('my-room-share').props.children).toBe('Block C · 2 share');
    expect(screen.queryByTestId('my-room-captain')).toBeNull();
    expect(screen.queryByText('Captain')).toBeNull();
    expect(screen.queryByText(/captain/i)).toBeNull();
    expect(rowIds()).toEqual(['my-room-mate-0', 'my-room-mate-1']);
    expect(within(screen.getByTestId('my-room-mate-0')).getByText('You')).toBeTruthy();
  });

  it('draws none either when the server sends no captain for a room that could have one (a week without)', async () => {
    await openRoom({ room: roomAnswer({ captain: null }) });

    expect(await hero()).toBeTruthy();
    expect(screen.queryByTestId('my-room-captain')).toBeNull();
  });
});

describe('a person without a room', () => {
  it('sees “No room assigned yet” and one line that says HR allocates rooms, and nothing else', async () => {
    const { server } = await openRoom({ room: null });

    const empty = await screen.findByTestId('my-room-empty');
    expect(within(empty).getByText('No room assigned yet')).toBeTruthy();
    expect(within(empty).getByText('Once HR allocates you a room, it will show up here.')).toBeTruthy();
    expect(screen.queryByTestId('my-room-hero')).toBeNull();
    expect(screen.queryByTestId('my-room-captain')).toBeNull();
    expect(screen.queryByTestId('my-room-roommates')).toBeNull();
    expect(screen.queryByTestId('my-room-error')).toBeNull();
    expect(server.requests('GET /me/room')).toHaveLength(1);
  });
});

describe('the photos', () => {
  it('are a strip of tiles in the order of the server, each a button that says which photo it is and when it goes', async () => {
    await openRoom();
    await hero();

    expect(tileIds()).toEqual(['my-room-photo-5', 'my-room-photo-4']);
    expect(screen.getByTestId('my-room-photo-image-5').props.source).toEqual({ uri: PHOTO_URLS[0] });
    expect(screen.getByTestId('my-room-photo-image-4').props.source).toEqual({ uri: PHOTO_URLS[1] });
    // Every tile is at least 44 pt in both directions, and is a button with a label.
    for (const id of tileIds()) {
      const tile = screen.getByTestId(id);
      const style = StyleSheet.flatten(tile.props.style);
      expect(style.width).toBeGreaterThanOrEqual(44);
      expect(style.height).toBeGreaterThanOrEqual(44);
      expect(tile.props.accessibilityRole).toBe('imagebutton');
    }
    expect(screen.getByRole('imagebutton', { name: 'Photo 1 of 2, 23 Nov, 5 days left, opens full screen' })).toBeTruthy();
    expect(screen.getByRole('imagebutton', { name: 'Photo 2 of 2, 22 Nov, 4 days left, opens full screen' })).toBeTruthy();
    // The caption is drawn (for the eye); a screen reader does not stop on it.
    expect(screen.getByText('23 Nov · 5 days left', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('22 Nov · 4 days left', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('Photos disappear after a week.')).toBeTruthy();
  });

  it('keeps showing the photo that was opened when the room is read again and a newer photo comes in front of it', async () => {
    const added: WirePhoto = {
      id: 6,
      url: 'https://portal.example.test/uploads/accommodation/room12_20261124081500_cc33.jpg',
      uploaded_by_name: CAPTAIN,
      uploaded_at: '2026-11-24T08:15:00+05:00',
      expires_in_days: 6,
    };
    const { state, server } = changing();
    await openRoom({ server });
    await fireEvent.press(await screen.findByTestId('my-room-photo-5'));
    screen.getByTestId('my-room-viewer');

    // A photo is added while the viewer is open. It is the newest, so the server puts it first.
    state.room = roomAnswer({ photos: [added, ...roomAnswer().photos] });
    await refocus();

    await waitFor(() => expect(tileIds()).toEqual(['my-room-photo-6', 'my-room-photo-5', 'my-room-photo-4']));
    const viewer = screen.getByTestId('my-room-viewer');
    // Still the picture that was opened, now the second of three: the pager moved to it with the list.
    expect(within(viewer).getByTestId('my-room-viewer-image-1', HIDDEN).props.source).toEqual({ uri: PHOTO_URLS[0] });
    expect(within(viewer).getByText('2 of 3', HIDDEN)).toBeTruthy();
    expect(within(viewer).getByTestId('my-room-viewer-stage').props.accessibilityValue).toEqual({ text: 'Room photo 2 of 3' });
  });

  it('closes the viewer for good when the photo that was opened is gone after the room is read again', async () => {
    const { state, server } = changing();
    await openRoom({ server });
    await fireEvent.press(await screen.findByTestId('my-room-photo-4'));
    screen.getByTestId('my-room-viewer');

    // The photo goes away while the viewer is open: it expired, or it was removed.
    state.room = roomAnswer({ photos: [roomAnswer().photos[0]] });
    await refocus();
    await waitFor(() => expect(tileIds()).toEqual(['my-room-photo-5']));
    await waitFor(() => expect(screen.queryByTestId('my-room-viewer')).toBeNull());

    // And it is put back: the view must not open again by itself.
    state.room = roomAnswer();
    await refocus();
    await waitFor(() => expect(tileIds()).toEqual(['my-room-photo-5', 'my-room-photo-4']));
    expect(screen.queryByTestId('my-room-viewer')).toBeNull();
  });

  it('gives screen reader focus to the tile that took the place of the photo that went away', async () => {
    const { state, server } = changing();
    await openRoom({ server });
    await hero();

    const focused = await focusAfterClosing(() => fireEvent.press(screen.getByTestId('my-room-photo-5')), 'my-room-viewer', async () => {
      state.room = roomAnswer({ photos: [roomAnswer().photos[1]] });
      await refocus();
    });

    expect(focused).toBe('my-room-photo-4');
  });

  it('open one photo full screen, the whole picture, and Close returns to the strip', async () => {
    await openRoom();
    await fireEvent.press(await screen.findByTestId('my-room-photo-5'));

    const viewer = screen.getByTestId('my-room-viewer');
    expect(within(viewer).getByTestId('my-room-viewer-image-0', HIDDEN).props.source).toEqual({ uri: PHOTO_URLS[0] });
    expect(within(viewer).getByTestId('my-room-viewer-image-0', HIDDEN).props.contentFit).toBe('contain');
    expect(within(viewer).getByTestId('my-room-viewer-stage').props.accessibilityValue).toEqual({ text: 'Room photo 1 of 2' });
    expect(within(viewer).getByText('23 Nov, 10:00 · by Test Person 0001')).toBeTruthy();

    await fireEvent.press(within(viewer).getByRole('button', { name: 'Close photo' }));

    await waitFor(() => expect(screen.queryByTestId('my-room-viewer')).toBeNull());
    expect(screen.getByTestId('my-room-photo-5')).toBeTruthy();
  });

  it('moves between the photos of the room with the paging of the viewer, and stops at the ends', async () => {
    await openRoom();
    await fireEvent.press(await screen.findByTestId('my-room-photo-4'));

    const stage = () => screen.getByTestId('my-room-viewer-stage');
    const adjust = (actionName: string) => fireEvent(stage(), 'accessibilityAction', { nativeEvent: { actionName } });
    const count = () => screen.getByTestId('my-room-viewer-count', HIDDEN).props.children;
    // The last photo: its credit has no uploader, and there is nothing after it.
    expect(count()).toBe('2 of 2');
    expect(screen.getByText('22 Nov, 18:30')).toBeTruthy();
    await adjust('increment');
    expect(count()).toBe('2 of 2');

    await adjust('decrement');
    expect(count()).toBe('1 of 2');
    expect(stage().props.accessibilityValue).toEqual({ text: 'Room photo 1 of 2' });
    expect(screen.getByText('23 Nov, 10:00 · by Test Person 0001')).toBeTruthy();
    await adjust('decrement');
    expect(count()).toBe('1 of 2');
    // Closing after moving still returns to the strip.
    await fireEvent.press(screen.getByRole('button', { name: 'Close photo' }));
    await waitFor(() => expect(screen.queryByTestId('my-room-viewer')).toBeNull(), { timeout: 3000 });
  });

  it('closes with the Android back button too', async () => {
    await openRoom();
    await fireEvent.press(await screen.findByTestId('my-room-photo-5'));
    screen.getByTestId('my-room-viewer');

    await act(async () => {
      screen.getByTestId('my-room-viewer-modal').props.onRequestClose();
    });

    await waitFor(() => expect(screen.queryByTestId('my-room-viewer')).toBeNull());
  });

  it('gives screen reader focus back to the tile that opened it', async () => {
    await openRoom();
    await hero();

    const focused = await focusAfterClosing(() => fireEvent.press(screen.getByTestId('my-room-photo-4')), 'my-room-viewer', 'my-room-viewer-close');

    expect(focused).toBe('my-room-photo-4');
  });

  it('draws no photo count when the room has one photo', async () => {
    await openRoom({ room: roomAnswer({ photos: [roomAnswer().photos[0]] }) });
    await fireEvent.press(await screen.findByTestId('my-room-photo-5'));

    expect(screen.getByTestId('my-room-viewer')).toBeTruthy();
    expect(screen.queryByTestId('my-room-viewer-count', HIDDEN)).toBeNull();
    expect(screen.getByLabelText('Room photo 1 of 1')).toBeTruthy();
  });

  it('says so when the room has no photos, instead of an empty card', async () => {
    await openRoom({ room: roomAnswer({ photos: [] }) });
    await hero();

    const none = screen.getByTestId('my-room-no-photos');
    expect(within(none).getByText('No photos yet')).toBeTruthy();
    expect(tileIds()).toEqual([]);
  });
});

describe('the states of the screen', () => {
  it('shows a skeleton with the footprint of the room while it loads, and says it is busy', async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openRoom({ hold });

    const skeleton = screen.getByTestId('my-room-skeleton');
    expect(skeleton.props.accessibilityLabel).toBe('Loading your room');
    expect(skeleton.props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.getByTestId('my-room-skeleton-hero')).toBeTruthy();
    expect(screen.getByTestId('my-room-skeleton-captain')).toBeTruthy();
    expect(screen.getByTestId('my-room-skeleton-mates')).toBeTruthy();
    expect(screen.queryByTestId('my-room-empty')).toBeNull();
    expect(screen.queryByTestId('my-room-error')).toBeNull();

    release();

    expect(await hero()).toBeTruthy();
    expect(screen.queryByTestId('my-room-skeleton')).toBeNull();
  });

  it('shows “Couldn’t load your room” with Try again when the first load fails, and the retry loads it', async () => {
    const server = createFakeServer();
    let failing = true;
    server.get('/me/room', () =>
      failing ? apiError('server_error', 'Something went wrong on our side. Try again in a moment.', 500) : ok(answer()),
    );
    await openRoom({ server });

    const error = await screen.findByTestId('my-room-error');
    expect(within(error).getByText("Couldn't load your room")).toBeTruthy();
    expect(within(error).getByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(screen.queryByTestId('my-room-empty')).toBeNull();
    expect(screen.queryByTestId('my-room-skeleton')).toBeNull();

    failing = false;
    await fireEvent.press(within(error).getByRole('button', { name: 'Try again' }));

    expect(await hero()).toBeTruthy();
    expect(screen.queryByTestId('my-room-error')).toBeNull();
    expect(server.requests('GET /me/room')).toHaveLength(2);
  });

  it('shows the same error card when the portal’s answer is not the shape of the contract, and draws no room from it', async () => {
    const server = createFakeServer();
    server.get('/me/room', () => ok({}));
    await openRoom({ server });

    const error = await screen.findByTestId('my-room-error');
    expect(within(error).getByText("Couldn't load your room")).toBeTruthy();
    // The kit's own sentence for a server error. The error's own message is not what the card says.
    expect(within(error).getByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(screen.queryByTestId('my-room-hero')).toBeNull();
    expect(screen.queryByTestId('my-room-empty')).toBeNull();
    expect(screen.queryByTestId('my-room-skeleton')).toBeNull();
  });

  it('says the person is offline when nothing is saved, and loads the room when the phone is back online', async () => {
    const { app, server } = await openRoom({ offline: true });

    const offline = await screen.findByTestId('my-room-offline-empty');
    expect(within(offline).getByText("You're offline")).toBeTruthy();
    expect(screen.queryByTestId('my-room-skeleton')).toBeNull();
    expect(screen.queryByTestId('my-room-empty')).toBeNull();
    expect(server.requests('GET /me/room')).toHaveLength(0);

    await app.setOnline(true);

    expect(await hero()).toBeTruthy();
    expect(screen.queryByTestId('my-room-offline-empty')).toBeNull();
  });

  it('keeps the room that is saved when the phone goes offline, with a banner that says so', async () => {
    const { client, stamp } = primed(2 * MINUTE);
    const { server } = await openRoom({ client, offline: true });

    expect(await hero()).toBeTruthy();
    expect(screen.getByTestId('my-room-label').props.children).toBe('Room A-07');
    expect(rowIds()).toHaveLength(3);
    expect(screen.getByText(`Offline · saved ${formatTime(stamp)}`)).toBeTruthy();
    expect(screen.queryByTestId('my-room-skeleton')).toBeNull();
    expect(screen.queryByTestId('my-room-error')).toBeNull();
    expect(screen.queryByTestId('my-room-offline-empty')).toBeNull();
    expect(server.requests('GET /me/room')).toHaveLength(0);
  });

  it('draws no offline banner while the phone is online', async () => {
    await openRoom();

    expect(await hero()).toBeTruthy();
    expect(screen.queryByTestId('my-room-offline')).toBeNull();
  });

  it('does not ask the server for a pull to refresh while offline: it says a connection is needed', async () => {
    const { client } = primed(MINUTE);
    const { server } = await openRoom({ client, offline: true });
    await hero();
    const before = server.requests('GET /me/room').length;

    refresh();

    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(server.requests('GET /me/room')).toHaveLength(before);
    expect(refreshing()).toBe(false);
  });

  it('reads the room again on pull to refresh', async () => {
    const { server } = await openRoom();
    await hero();
    const before = server.requests('GET /me/room').length;

    refresh();

    await waitFor(() => expect(server.requests('GET /me/room')).toHaveLength(before + 1));
  });

  it('shows the forbidden state, and asks for nothing, without my_room.access', async () => {
    const { server } = await openRoom({ caps: ['my_room.menu'] });

    expect(await screen.findByTestId('my-room-forbidden')).toBeTruthy();
    expect(server.requests('GET /me/room')).toHaveLength(0);
  });

  it('shows the forbidden state when the server answers 403, and no longer shows a room it saved', async () => {
    const { client } = primed(MINUTE);
    const server = createFakeServer();
    server.get('/me/room', () => forbidden());
    await openRoom({ client, server });

    expect(await screen.findByTestId('my-room-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('my-room-hero')).toBeNull();
    expect(screen.queryByTestId('my-room-error')).toBeNull();
  });

  it('leaves through Back: to the screen it was opened from, or to Home when a push or a link opened it', async () => {
    const { app } = await openRoom();
    await hero();

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    // Nothing is under this screen in the harness, so Back goes to the Home tab.
    expect(app.router?.replace).toHaveBeenCalledWith('/(tabs)/home');
    expect(app.router?.back).not.toHaveBeenCalled();
  });
});
