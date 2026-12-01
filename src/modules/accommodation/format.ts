/**
 * The words and the small calculations of the Accommodation screens. Everything here is a pure function of the overview, so
 * the screens stay thin and the rules are tested without a screen.
 */
import { formatDateTime } from '@/lib/format';
import { formatBytes } from '@/lib/files';

import {
  MAX_PHOTO_BYTES,
  PHOTO_TYPES,
  type AssignableUser,
  type BlockStats,
  type Candidate,
  type Occupant,
  type Overview,
  type Room,
  type RoomPhoto,
} from './schemas';

/** "Block A", "Block B" for a segment, and the rooms it has: "Block C, 1 room", "Block A, 3 rooms". */
export function blockSegmentLabel(block: string, rooms: number): string {
  return `Block ${block}, ${rooms} ${rooms === 1 ? 'room' : 'rooms'}`;
}

/** The name of a room in a sentence: "Room B-12". */
export function roomName(room: Pick<Room, 'room_number'>): string {
  return `Room ${room.room_number}`;
}

/** "Room B-12, Block B", for a heading and for a screen reader. */
export function roomLong(room: Pick<Room, 'room_number' | 'block'>): string {
  return `${roomName(room)}, Block ${room.block}`;
}

/** "2 of 4 beds". */
export function bedsText(room: Pick<Room, 'capacity' | 'occupants'>): string {
  return `${room.occupants.length} of ${room.capacity} beds`;
}

export function isFull(room: Pick<Room, 'capacity' | 'occupants'>): boolean {
  return room.occupants.length >= room.capacity;
}

/** The occupant who is this week's captain, or null. */
export function captainOf(room: Pick<Room, 'occupants'>): Occupant | null {
  return room.occupants.find((occupant) => occupant.is_captain) ?? null;
}

/** What a room card tells a screen reader, in one sentence: where, how full, flagged, who is captain. */
export function roomSummary(room: Room): string {
  const parts = [roomLong(room), bedsText(room)];
  if (room.flag_label) parts.push(`flagged: ${room.flag_label}`);
  const captain = captainOf(room);
  if (captain) parts.push(`captain ${captain.name}`);
  else if (!room.captain_enabled) parts.push('no captain');
  return parts.join(', ');
}

/** "Not in a room yet" and "Moves from B-12" for the line under a person in the picker. */
export function moveText(person: Pick<AssignableUser, 'current_room' | 'current_room_id'>, rooms: readonly Room[]): string {
  const known = person.current_room_id === null ? undefined : rooms.find((room) => room.id === person.current_room_id);
  if (known) return `Moves from ${known.room_number}`;
  if (person.current_room) return `Moves from ${person.current_room}`;
  return 'Not in a room yet';
}

/** A picked person of the picker: the people list's own person plus where they live now. */
export function toCandidate(user: AssignableUser, rooms: readonly Room[]): Candidate {
  return {
    id: user.id,
    staff_id: user.staff_id,
    name: user.name,
    department: user.department,
    // The picker prints the department, then this line, then the staff ID.
    position: moveText(user, rooms),
    current_room: user.current_room,
    current_room_id: user.current_room_id,
  };
}

/**
 * The picker's line for a search whose list the server cut (it answers at most SEARCH_LIMIT people), or null when everyone who
 * matched is on screen: "73 people match. Type more to narrow the list."
 */
export function cutListSentence(users: readonly unknown[], total: number | null): string | null {
  if (total === null || total <= users.length) return null;
  return `${total} people match. Type more to narrow the list.`;
}

/** True when adding this person takes them out of another room. */
export function isMove(person: Pick<Candidate, 'current_room' | 'current_room_id'>, target: Pick<Room, 'id'>): boolean {
  if (person.current_room_id === null && !person.current_room) return false;
  return person.current_room_id !== target.id;
}

/** The sentence of the question before a staff member is put in a room. They are told by the server, and the question says so. */
export function assignQuestion(
  person: Pick<Candidate, 'name' | 'current_room' | 'current_room_id'>,
  room: Room,
  rooms: readonly Room[],
): { title: string; message: string; confirmLabel: string } {
  if (isMove(person, room)) {
    const from = moveText(person, rooms).replace(/^Moves from /, '');
    return {
      title: `Move ${person.name} to ${room.room_number}?`,
      message: `They leave ${from} and move into ${roomName(room)}. They will be told.`,
      confirmLabel: 'Move',
    };
  }
  return {
    title: `Add ${person.name} to ${room.room_number}?`,
    message: `They will be told they have been given ${roomName(room)}.`,
    confirmLabel: 'Add',
  };
}

// --- the words of a write -------------------------------------------------------------------------------------

/**
 * What is shown when a write's answer could not be read. The server may have made the change, so this says neither that it did
 * nor that it did not; the overview is read again so that the screen shows what is true.
 */
export const UNREADABLE_ANSWER = "CoraFlow couldn't read the answer. The rooms are being loaded again to show what changed.";

// --- searching and counting ---------------------------------------------------------------------------------------------

const clean = (text: string) => text.trim().toLowerCase();

/** The rooms of one block that match what was typed: a room number or an occupant's name (any case, any part). */
export function filterRooms(rooms: readonly Room[], block: string, query: string): Room[] {
  const inBlock = rooms.filter((room) => room.block === block);
  const needle = clean(query);
  if (needle === '') return inBlock;
  return inBlock.filter(
    (room) => room.room_number.toLowerCase().includes(needle) || room.occupants.some((occupant) => occupant.name.toLowerCase().includes(needle)),
  );
}

/** How many rooms match in each block, for "No match in Block A. 2 rooms match in Block B." */
export function matchesByBlock(rooms: readonly Room[], blocks: readonly string[], query: string): Record<string, number> {
  const result: Record<string, number> = {};
  for (const block of blocks) result[block] = filterRooms(rooms, block, query).length;
  return result;
}

/** The numbers of every block, counted from the rooms. The server sends them too; this keeps them true after a local change. */
export function computeStats(blocks: readonly string[], rooms: readonly Room[]): Record<string, BlockStats> {
  const stats: Record<string, BlockStats> = {};
  for (const block of blocks) stats[block] = { rooms: 0, beds: 0, occupied: 0 };
  for (const room of rooms) {
    const entry = stats[room.block];
    if (!entry) continue;
    entry.rooms += 1;
    entry.beds += room.capacity;
    entry.occupied += room.occupants.length;
  }
  return stats;
}

/** The numbers of one block; zeros for a block the server did not count. */
export function statsOf(overview: Overview, block: string): BlockStats {
  return overview.stats[block] ?? { rooms: 0, beds: 0, occupied: 0 };
}

/** The share a new room in this block starts with. */
export function defaultCapacity(overview: Overview | undefined, block: string, fallback: Readonly<Record<string, number>>): number {
  const wanted = overview?.defaults[block] ?? fallback[block] ?? 2;
  return Math.min(10, Math.max(1, wanted));
}

// --- photos -------------------------------------------------------------------------------------------------------------

/** "expires in 5 days", "expires tomorrow" and "expires today". */
export function expiryText(days: number): string {
  if (days <= 0) return 'expires today';
  if (days === 1) return 'expires tomorrow';
  return `expires in ${days} days`;
}

/** The caption under a photo: who uploaded it, when, and in how many days it goes ("Test Person · 12 Nov, 14:05 · expires in 5 days"). */
export function photoCaption(photo: Pick<RoomPhoto, 'uploaded_by_name' | 'uploaded_at' | 'expires_in_days'>): string {
  const when = photo.uploaded_at ? formatDateTime(photo.uploaded_at, { year: 'never' }) : '';
  return [photo.uploaded_by_name, when, expiryText(photo.expires_in_days)].filter((part) => part !== null && part !== '').join(' · ');
}

/** The limit as the sentences write it. */
export const PHOTO_LIMIT_TEXT = '5 MB';

/** The sentence for a photo above the limit. */
export function photoTooLargeSentence(bytes?: number): string {
  return bytes === undefined
    ? `That photo is too large. Photos can be up to ${PHOTO_LIMIT_TEXT}.`
    : `That photo is too large (${formatBytes(bytes)}). Photos can be up to ${PHOTO_LIMIT_TEXT}.`;
}

export const PHOTO_TYPE_SENTENCE = 'Use a JPG, PNG or WebP photo.';

/**
 * The guard before an upload: a sentence when the photo may not be sent, null when it may. The server enforces the same rules
 * (422 on `photo`); checking first means a too-large file never leaves the phone.
 */
export function photoProblem(image: { size?: number | null; type?: string | null }): string | null {
  if (typeof image.size === 'number' && image.size > MAX_PHOTO_BYTES) return photoTooLargeSentence(image.size);
  const type = (image.type ?? '').toLowerCase();
  if (type !== '' && !(PHOTO_TYPES as readonly string[]).includes(type) && type !== 'image/jpg') return PHOTO_TYPE_SENTENCE;
  return null;
}

// --- new rooms ----------------------------------------------------------------------------------------------------------

/** The number the server gives room `n` of a range in a block: "B-05". */
export function rangeRoomNumber(block: string, n: number): string {
  return `${block}-${String(n).padStart(2, '0')}`;
}

/** What a range will make, in words ("B-05 to B-12, 8 rooms"), or null while the two numbers are not a range yet. */
export function rangePreview(block: string, from: string, to: string): string | null {
  if (!/^\d+$/.test(from.trim()) || !/^\d+$/.test(to.trim())) return null;
  const first = Number(from);
  const last = Number(to);
  if (first < 1 || last > 200 || last < first) return null;
  const count = last - first + 1;
  const names = first === last ? rangeRoomNumber(block, first) : `${rangeRoomNumber(block, first)} to ${rangeRoomNumber(block, last)}`;
  return `${names}, ${count === 1 ? '1 room' : `${count} rooms`}`;
}
