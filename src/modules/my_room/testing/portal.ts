/**
 * A stand-in for `GET /me/room` (wave C plan section 9, parity row ACC-14) and made-up people, for the tests of this module
 * only. Nobody here is real: every name starts with "Test", and the room, the departments and the pictures are invented.
 */
import { ok, type FakeReply } from '@/testing/envelope';
import type { FakeServer, Handler } from '@/testing/fakeServer';

/** What an ordinary person holds: the screen opens, and the launcher tile shows. */
export const CAPS = ['my_room.access', 'my_room.menu'];

/** Tuesday 24 November 2026, 09:41 in the Maldives: inside the week Monday 23 to Sunday 29 November. */
export const NOW = Date.parse('2026-11-24T09:41:00+05:00');

/** That week, as the captain block writes it. */
export const WEEK = 'Mon 23 Nov to Sun 29 Nov';

export const CAPTAIN = 'Test Person 0001';
export const ME = 'Test Person 0002';
export const GUEST = 'Test Person 0003';

export const PHOTO_URLS = [
  'https://portal.example.test/uploads/accommodation/room12_20261123100000_aa11.jpg',
  'https://portal.example.test/uploads/accommodation/room12_20261122183000_bb22.jpg',
] as const;

/** One row of `roommates`, as the server sends it. */
export interface WireMate {
  name: string;
  department: string;
  is_captain: boolean;
  is_guest: boolean;
  is_me: boolean;
}

/** One row of `photos`, as the server sends it. */
export interface WirePhoto {
  id: number;
  url: string;
  uploaded_by_name: string | null;
  uploaded_at: string;
  expires_in_days: number;
}

/** The room of `GET /me/room`, as the server sends it. Every test starts from this and changes what it needs. */
export interface WireRoom {
  id: number;
  block: string;
  room_number: string | null;
  /** Null only in a test that plays an older server that sends no label. */
  label: string | null;
  capacity: number;
  notes: string | null;
  flag_label: string | null;
  captain_enabled: boolean;
  captain: { name: string; is_me: boolean } | null;
  roommates: WireMate[];
  photos: WirePhoto[];
}

/**
 * Room A-07 in Block A, three share: a captain who is somebody else, the person themselves, and an external guest. Two photos,
 * newest first, as the server orders them.
 */
export function roomAnswer(overrides: Partial<WireRoom> = {}): WireRoom {
  return {
    id: 12,
    block: 'A',
    room_number: 'A-07',
    label: 'Room A-07 (Block A)',
    capacity: 3,
    notes: null,
    flag_label: null,
    captain_enabled: true,
    captain: { name: CAPTAIN, is_me: false },
    roommates: [
      { name: CAPTAIN, department: 'Kitchen', is_captain: true, is_guest: false, is_me: false },
      { name: ME, department: 'Laundry', is_captain: false, is_guest: false, is_me: true },
      { name: GUEST, department: '', is_captain: false, is_guest: true, is_me: false },
    ],
    photos: [
      {
        id: 5,
        url: PHOTO_URLS[0],
        uploaded_by_name: CAPTAIN,
        uploaded_at: '2026-11-23T10:00:00+05:00',
        expires_in_days: 5,
      },
      {
        id: 4,
        url: PHOTO_URLS[1],
        uploaded_by_name: null,
        uploaded_at: '2026-11-22T18:30:00+05:00',
        expires_in_days: 4,
      },
    ],
    ...overrides,
  };
}

/**
 * The same room where the person themselves is this week's captain, as the server sends it: the captain first, and their own
 * row carries both marks.
 */
export function iAmCaptainAnswer(): WireRoom {
  const room = roomAnswer();
  const mine = room.roommates[1];
  return {
    ...room,
    captain: { name: ME, is_me: true },
    roommates: [
      { ...mine, is_captain: true },
      { ...room.roommates[0], is_captain: false },
      room.roommates[2],
    ],
  };
}

/** A room of two: it never has a captain, so the server sends none. */
export function twoShareAnswer(): WireRoom {
  return roomAnswer({
    capacity: 2,
    label: 'Room C-04 (Block C)',
    block: 'C',
    room_number: 'C-04',
    captain_enabled: false,
    captain: null,
    roommates: [
      { name: ME, department: 'Laundry', is_captain: false, is_guest: false, is_me: true },
      { name: CAPTAIN, department: 'Kitchen', is_captain: false, is_guest: false, is_me: false },
    ],
    photos: [],
  });
}

/** The whole answer: `{room: ...}`, or `{room: null}` for a person without a room. */
export function answer(room: WireRoom | null = roomAnswer()): { room: WireRoom | null } {
  return { room };
}

export interface InstallOptions {
  /** The route answers only once this promise has settled: for a test of what shows while the room loads. */
  hold?: Promise<unknown>;
}

/**
 * Puts `GET /me/room` on a fake server. Give a ready answer, or a handler that reads a state the test changes between calls:
 *
 *     const state = { room: roomAnswer() };
 *     installRoomRoute(server, () => ok({ room: state.room }));
 */
export function installRoomRoute(
  server: FakeServer,
  reply: FakeReply | Handler = ok(answer()),
  options: InstallOptions = {},
): void {
  server.get('/me/room', async (request) => {
    if (options.hold) await options.hold;
    return typeof reply === 'function' ? reply(request, server) : reply;
  });
}
