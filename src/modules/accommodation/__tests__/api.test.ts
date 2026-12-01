import { api } from '@/lib/api';

import {
  EXPORT_MIME,
  EXPORT_PATH,
  addOccupant,
  createRooms,
  deletePhoto,
  deleteRoom,
  fetchAssignableUsers,
  fetchOverview,
  flagRoom,
  removeCaptain,
  removeOccupant,
  rotateCaptains,
  setCaptain,
  updateRoom,
  uploadPhoto,
} from '../api';
import { roomJson, seedRooms } from '../testing/portal';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn(), upload: jest.fn() } };
});

const mocked = api as unknown as Record<'get' | 'post' | 'put' | 'patch' | 'delete' | 'upload', jest.Mock>;
const [room] = seedRooms();
const answer = (message: string, withRoom: unknown = roomJson(room)) => ({ data: { message, room: withRoom }, meta: {} });
const KEY = 'key-of-this-write';
const PERSON = { id: 1, staff_id: 'TEST0201', name: 'Test Person One', department: null, position: null, current_room: null, current_room_id: null };

beforeEach(() => {
  for (const verb of Object.values(mocked)) verb.mockReset();
});

describe('the reads', () => {
  it('reads the overview and checks the answer', async () => {
    mocked.get.mockResolvedValue({ data: { rooms: seedRooms().map(roomJson) }, meta: {} });
    const signal = new AbortController().signal;

    const result = await fetchOverview(signal);

    expect(mocked.get).toHaveBeenCalledWith('/accommodation', { signal });
    expect(result.data.rooms).toHaveLength(6);
    expect(result.data.blocks).toEqual(['A', 'B', 'C']);
  });

  it('refuses an overview that is not the contract (a screen never sees it)', async () => {
    mocked.get.mockResolvedValue({ data: null, meta: {} });
    await expect(fetchOverview()).rejects.toThrow();
  });

  it('asks for the people with the typed text, trimmed, and none when it is empty', async () => {
    mocked.get.mockResolvedValue({ data: [PERSON], meta: { total: 1 } });

    const found = await fetchAssignableUsers('  test  ');

    expect(mocked.get).toHaveBeenLastCalledWith('/accommodation/assignable-users', { query: { q: 'test' }, signal: undefined });
    expect(found.users).toEqual([expect.objectContaining({ id: 1, name: 'Test Person One' })]);
    expect(found.total).toBe(1);

    await fetchAssignableUsers('   ');
    expect(mocked.get).toHaveBeenLastCalledWith('/accommodation/assignable-users', { query: undefined, signal: undefined });
  });

  it('keeps how many people matched before the server cut its list, and says nothing when the server did not', async () => {
    mocked.get.mockResolvedValue({ data: [PERSON], meta: { total: 73 } });
    await expect(fetchAssignableUsers('a')).resolves.toMatchObject({ total: 73 });

    mocked.get.mockResolvedValue({ data: [PERSON], meta: {} });
    await expect(fetchAssignableUsers('a')).resolves.toMatchObject({ total: null });
  });

  it('sends at most 100 characters of the text: that is all the server takes', async () => {
    mocked.get.mockResolvedValue({ data: [], meta: { total: 0 } });

    await fetchAssignableUsers(`x${'y'.repeat(150)}`);

    expect(mocked.get).toHaveBeenLastCalledWith('/accommodation/assignable-users', { query: { q: `x${'y'.repeat(99)}` }, signal: undefined });
  });
});

describe('the writes', () => {
  it('creates one room or a range', async () => {
    mocked.post.mockResolvedValue({ data: { message: 'Room A-01 added to Block A.', rooms: [roomJson(room)] }, meta: {} });

    const created = await createRooms({ block: 'A', capacity: 3, bulk_from: 1, bulk_to: 4 }, KEY);

    expect(mocked.post).toHaveBeenCalledWith('/accommodation/rooms', { block: 'A', capacity: 3, bulk_from: 1, bulk_to: 4 }, { idempotencyKey: KEY });
    expect(created.rooms).toHaveLength(1);
    expect(created.message).toBe('Room A-01 added to Block A.');
  });

  it('changes and deletes a room by id', async () => {
    mocked.patch.mockResolvedValue(answer('Room A-01 updated.'));
    mocked.delete.mockResolvedValue(answer('Room A-01 removed from Block A.', null));

    await updateRoom(1, { room_number: 'A-01', capacity: 3, notes: null, captain_exempt: false }, KEY);
    expect(mocked.patch).toHaveBeenCalledWith('/accommodation/rooms/1', { room_number: 'A-01', capacity: 3, notes: null, captain_exempt: false }, { idempotencyKey: KEY });

    await expect(deleteRoom(1, KEY)).resolves.toEqual({ message: 'Room A-01 removed from Block A.', room: null });
    expect(mocked.delete).toHaveBeenCalledWith('/accommodation/rooms/1', { idempotencyKey: KEY });
  });

  it('flags a room with a label, and removes the flag with null', async () => {
    mocked.post.mockResolvedValue(answer('Room A-01 (Block A) flagged: Deep cleaning'));

    await flagRoom(1, 'Deep cleaning', KEY);
    expect(mocked.post).toHaveBeenLastCalledWith('/accommodation/rooms/1/flag', { flag_label: 'Deep cleaning' }, { idempotencyKey: KEY });
    await flagRoom(1, null, KEY);
    expect(mocked.post).toHaveBeenLastCalledWith('/accommodation/rooms/1/flag', { flag_label: null }, { idempotencyKey: KEY });
  });

  it('adds a staff member by user id or a guest by name, and removes an occupant by assignment', async () => {
    mocked.post.mockResolvedValue(answer('Done.'));
    mocked.delete.mockResolvedValue(answer('Done.'));

    await addOccupant(2, { user_id: 204 }, KEY);
    expect(mocked.post).toHaveBeenLastCalledWith('/accommodation/rooms/2/occupants', { user_id: 204 }, { idempotencyKey: KEY });
    await addOccupant(2, { guest_name: 'Test Contractor' }, KEY);
    expect(mocked.post).toHaveBeenLastCalledWith('/accommodation/rooms/2/occupants', { guest_name: 'Test Contractor' }, { idempotencyKey: KEY });
    await removeOccupant(1002, KEY);
    expect(mocked.delete).toHaveBeenLastCalledWith('/accommodation/assignments/1002', { idempotencyKey: KEY });
  });

  it('sets and removes the captain with PUT and DELETE on the leader path', async () => {
    mocked.put.mockResolvedValue(answer('Test Person Two is now the captain of Room A-01 (Block A).'));
    mocked.delete.mockResolvedValue(answer('Test Person One removed as captain of Room A-01 (Block A).'));

    await setCaptain(1, 1002, KEY);
    expect(mocked.put).toHaveBeenCalledWith('/accommodation/rooms/1/leader', { assignment_id: 1002 }, { idempotencyKey: KEY });
    await removeCaptain(1, KEY);
    expect(mocked.delete).toHaveBeenLastCalledWith('/accommodation/rooms/1/leader', { idempotencyKey: KEY });
  });

  it('uploads a photo as multipart with the field "photo", and removes one by id', async () => {
    mocked.upload.mockResolvedValue(answer('Photo added.'));
    mocked.delete.mockResolvedValue(answer('Photo removed.'));

    await uploadPhoto(3, { uri: 'file:///cache/ImagePicker/room.jpg', name: 'room.jpg', type: 'image/jpeg' }, KEY);

    const [path, form, options] = mocked.upload.mock.calls[0];
    expect(path).toBe('/accommodation/rooms/3/photos');
    expect([...(form as FormData).keys()]).toEqual(['photo']);
    expect(options).toEqual({ idempotencyKey: KEY });
    await deletePhoto(9, KEY);
    expect(mocked.delete).toHaveBeenLastCalledWith('/accommodation/photos/9', { idempotencyKey: KEY });
  });

  it('rotates the captains and reads only the sentence', async () => {
    mocked.post.mockResolvedValue({ data: { message: 'Captains rotated for 4 room(s).' }, meta: {} });
    await expect(rotateCaptains(KEY)).resolves.toEqual({ message: 'Captains rotated for 4 room(s).' });
    expect(mocked.post).toHaveBeenCalledWith('/accommodation/rotate-leaders', {}, { idempotencyKey: KEY });
  });

  it('leaves the key empty when none is given, so that the client makes a new one', async () => {
    mocked.post.mockResolvedValue({ data: { message: 'Captains rotated for 4 room(s).' }, meta: {} });
    mocked.delete.mockResolvedValue(answer('Photo removed.'));

    await rotateCaptains();
    expect(mocked.post).toHaveBeenLastCalledWith('/accommodation/rotate-leaders', {}, { idempotencyKey: undefined });
    await deletePhoto(9);
    expect(mocked.delete).toHaveBeenLastCalledWith('/accommodation/photos/9', { idempotencyKey: undefined });
  });

  it('names the export file the screen downloads', () => {
    expect(EXPORT_PATH).toBe('/accommodation/export');
    expect(EXPORT_MIME).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
});
