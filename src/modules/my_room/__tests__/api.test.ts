/**
 * The mapper of My Room: what `api.ts` makes out of the checked answer of `GET /me/room`, and how it reads it. The names are
 * made-up people.
 */
import { ApiError, api } from '@/lib/api';

import { UNREADABLE_ROOM_MESSAGE, fetchMyRoom, toMyRoom } from '../api';
import { myRoomAnswerSchema } from '../schemas';
import { CAPTAIN, GUEST, ME, PHOTO_URLS, answer, iAmCaptainAnswer, roomAnswer, twoShareAnswer } from '../testing/portal';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn() } };
});

const mocked = api as unknown as { get: jest.Mock };
const parse = (body: unknown) => myRoomAnswerSchema.parse(body);

beforeEach(() => mocked.get.mockReset());

describe('toMyRoom', () => {
  it('maps the documented answer to the shape the screen uses', () => {
    expect(toMyRoom(parse(answer()))).toEqual({
      id: '12',
      block: 'A',
      roomNumber: 'A-07',
      label: 'Room A-07 (Block A)',
      capacity: 3,
      flagLabel: null,
      notes: null,
      captainEnabled: true,
      captain: { name: CAPTAIN, isMe: false },
      roommates: [
        { name: CAPTAIN, department: 'Kitchen', isCaptain: true, isGuest: false, isMe: false },
        { name: ME, department: 'Laundry', isCaptain: false, isGuest: false, isMe: true },
        { name: GUEST, department: null, isCaptain: false, isGuest: true, isMe: false },
      ],
      photos: [
        { id: '5', url: PHOTO_URLS[0], uploadedAt: '2026-11-23T10:00:00+05:00', uploadedByName: CAPTAIN, expiresInDays: 5 },
        { id: '4', url: PHOTO_URLS[1], uploadedAt: '2026-11-22T18:30:00+05:00', uploadedByName: null, expiresInDays: 4 },
      ],
    });
  });

  it('keeps the notes and the flag the website shows too', () => {
    const room = toMyRoom(parse(answer(roomAnswer({ notes: 'Sea view', flag_label: 'Needs repair' }))));

    expect(room).toMatchObject({ notes: 'Sea view', flagLabel: 'Needs repair' });
  });

  it('is null for a person without a room', () => {
    expect(toMyRoom(parse({ room: null }))).toBeNull();
  });

  it('keeps the order of the server: the captain first, then the others as they moved in', () => {
    const room = toMyRoom(parse(answer()));

    expect(room?.roommates.map((mate) => mate.name)).toEqual([CAPTAIN, ME, GUEST]);
    expect(room?.roommates[0].isCaptain).toBe(true);
    expect(room?.photos.map((photo) => photo.id)).toEqual(['5', '4']);
  });

  it("says so when the person is this week's captain, on the captain and on their own row", () => {
    const room = toMyRoom(parse(answer(iAmCaptainAnswer())));

    expect(room?.captain).toEqual({ name: ME, isMe: true });
    expect(room?.roommates[0]).toEqual({ name: ME, department: 'Laundry', isCaptain: true, isGuest: false, isMe: true });
    expect(room?.roommates.filter((mate) => mate.isCaptain)).toHaveLength(1);
  });

  it('has no captain for a room of two', () => {
    const room = toMyRoom(parse(answer(twoShareAnswer())));

    expect(room).toMatchObject({ capacity: 2, captainEnabled: false, captain: null, photos: [] });
    expect(room?.roommates.some((mate) => mate.isCaptain)).toBe(false);
    expect(room?.roommates.find((mate) => mate.isMe)?.name).toBe(ME);
  });

  it('writes "Room <number>" when the server sends a number but no label', () => {
    const room = toMyRoom(parse(answer(roomAnswer({ label: null }))));

    expect(room?.label).toBe('Room A-07');
  });
});

describe('fetchMyRoom', () => {
  it('reads GET /me/room, checks the answer and maps it', async () => {
    mocked.get.mockResolvedValue({ data: answer(), meta: { tz: 'Indian/Maldives' } });
    const signal = new AbortController().signal;

    const result = await fetchMyRoom(signal);

    expect(mocked.get).toHaveBeenCalledWith('/me/room', { signal });
    expect(result.meta).toEqual({ tz: 'Indian/Maldives' });
    expect(result.data?.label).toBe('Room A-07 (Block A)');
    expect(result.data?.roommates).toHaveLength(3);
  });

  it('answers null for a person without a room', async () => {
    mocked.get.mockResolvedValue({ data: { room: null }, meta: {} });

    const result = await fetchMyRoom();

    expect(result.data).toBeNull();
  });

  it('refuses an answer that is not the contract: a screen never sees it', async () => {
    for (const wrong of [null, {}, { rooms: [] }, { room: { id: 1 } }]) {
      mocked.get.mockResolvedValue({ data: wrong, meta: {} });

      await expect(fetchMyRoom()).rejects.toMatchObject({ name: 'ApiError', code: 'server_error', message: UNREADABLE_ROOM_MESSAGE });
    }
  });

  it('throws it as a server error that is not retried behind the person’s back; the card shows the kit’s sentence, not this message', async () => {
    mocked.get.mockResolvedValue({ data: {}, meta: {} });

    let thrown: unknown = undefined;
    await fetchMyRoom().catch((error: unknown) => {
      thrown = error;
    });

    expect(thrown).toBeInstanceOf(ApiError);
    const failure = thrown as ApiError;
    // The message travels with the error; what the card says is the screen's test (MyRoomScreen.test.tsx).
    expect(failure.message).toBe(UNREADABLE_ROOM_MESSAGE);
    expect(failure.code).toBe('server_error');
    expect(failure.isRetryable()).toBe(false);
    expect(failure.isForbidden()).toBe(false);
  });
});
