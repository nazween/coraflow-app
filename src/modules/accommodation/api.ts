/**
 * The calls of the Accommodation module (wave C plan section 9, rows ACC-01 to ACC-13). Every answer is read through a schema
 * before a screen sees it. All of them need `accommodation.access`; the server refuses anyone else with a 403.
 *
 *   GET    /accommodation                          {blocks, defaults, stats, rooms[...]}   (ACC-01)
 *   GET    /accommodation/assignable-users?q=      at most 50 people with where they live now
 *   GET    /accommodation/export                   the Excel file, downloaded by ExportButton (ACC-02)
 *   POST   /accommodation/rooms                    {block, capacity, room_number | bulk_from + bulk_to, notes} (ACC-03)
 *   PATCH  /accommodation/rooms/{id}               {room_number, capacity, notes, captain_exempt}  (ACC-04)
 *   DELETE /accommodation/rooms/{id}               (ACC-05)
 *   POST   /accommodation/rooms/{id}/flag          {flag_label}: a blank label removes the flag (ACC-06)
 *   POST   /accommodation/rooms/{id}/occupants     {user_id} or {guest_name}  (ACC-07)
 *   DELETE /accommodation/assignments/{id}         (ACC-08)
 *   POST   /accommodation/rooms/{id}/photos        multipart `photo`, JPG, PNG or WebP up to 5 MB  (ACC-09)
 *   DELETE /accommodation/photos/{id}              (ACC-10)
 *   PUT    /accommodation/rooms/{id}/leader        {assignment_id}: the captain  (ACC-11)
 *   DELETE /accommodation/rooms/{id}/leader        no captain  (ACC-12)
 *   POST   /accommodation/rotate-leaders           {message}  (ACC-13)
 *
 * Every write that changes a room answers `{message, room}` (`room` is null after a delete, `rooms` holds a whole range). A
 * refusal the website also makes (room full, already in this room, a name twice) is a 422 with the website's own sentence.
 *
 * Every write takes the `Idempotency-Key` to send (plan section 5.5). The screens keep one key per write for as long as the
 * server has not answered it (`retryKey.ts`), so a press after a lost answer replays the first answer and nothing is done twice.
 * Without a key the client makes a new one for each call.
 */
import { api } from '@/lib/api';
import { appendFile, type FormFileSource } from '@/lib/files';

import {
  parseAssignableUsers,
  parseCreatedAnswer,
  parseMessageAnswer,
  parseOverview,
  parseRoomAnswer,
  type AssignableUser,
  type CreateRoomBody,
  type CreatedAnswer,
  type MessageAnswer,
  type Overview,
  type RoomAnswer,
} from './schemas';

const BASE = '/accommodation';

/** The path ExportButton downloads. */
export const EXPORT_PATH = `${BASE}/export`;
export const EXPORT_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Every block, room, occupant and photo in one answer. */
export async function fetchOverview(signal?: AbortSignal): Promise<{ data: Overview; meta: Record<string, unknown> }> {
  const result = await api.get<unknown>(BASE, { signal });
  return { data: parseOverview(result.data), meta: (result.meta ?? {}) as Record<string, unknown> };
}

/** The server answers at most this many people to one search; `meta.total` says how many matched before that cut. */
export const SEARCH_LIMIT = 50;
/** The longest search the server takes (it refuses a longer one with a 422). */
const SEARCH_MAX = 100;

/** What the people search answers: the people it lists, and how many matched before it cut the list (null: it did not say). */
export interface AssignablePeople {
  users: AssignableUser[];
  total: number | null;
}

/** The people who can be put in a room, found by name, staff ID or department. At most SEARCH_LIMIT of them. */
export async function fetchAssignableUsers(query: string, signal?: AbortSignal): Promise<AssignablePeople> {
  const q = query.trim().slice(0, SEARCH_MAX);
  const result = await api.get<unknown, { total?: unknown }>(`${BASE}/assignable-users`, { query: q === '' ? undefined : { q }, signal });
  const { total } = result.meta;
  return { users: parseAssignableUsers(result.data), total: typeof total === 'number' ? total : null };
}

/** Adds one room or a range of rooms to a block. */
export async function createRooms(body: CreateRoomBody, idempotencyKey?: string): Promise<CreatedAnswer> {
  const result = await api.post<unknown>(`${BASE}/rooms`, body, { idempotencyKey });
  return parseCreatedAnswer(result.data);
}

export interface RoomChanges {
  room_number: string;
  capacity: number;
  notes: string | null;
  captain_exempt: boolean;
}

/** Changes a room's number, beds, notes and captain exemption. */
export async function updateRoom(roomId: number, changes: RoomChanges, idempotencyKey?: string): Promise<RoomAnswer> {
  const result = await api.patch<unknown>(`${BASE}/rooms/${roomId}`, changes, { idempotencyKey });
  return parseRoomAnswer(result.data);
}

/** Deletes an empty room. */
export async function deleteRoom(roomId: number, idempotencyKey?: string): Promise<RoomAnswer> {
  const result = await api.delete<unknown>(`${BASE}/rooms/${roomId}`, { idempotencyKey });
  return parseRoomAnswer(result.data);
}

/** Sets the flag label of a room; `null` removes the flag. */
export async function flagRoom(roomId: number, label: string | null, idempotencyKey?: string): Promise<RoomAnswer> {
  const result = await api.post<unknown>(`${BASE}/rooms/${roomId}/flag`, { flag_label: label }, { idempotencyKey });
  return parseRoomAnswer(result.data);
}

/** Puts a staff member (`user_id`, a move when they live elsewhere) or an external guest (`guest_name`) in a room. */
export async function addOccupant(roomId: number, who: { user_id: number } | { guest_name: string }, idempotencyKey?: string): Promise<RoomAnswer> {
  const result = await api.post<unknown>(`${BASE}/rooms/${roomId}/occupants`, who, { idempotencyKey });
  return parseRoomAnswer(result.data);
}

/** Takes an occupant out of their room. */
export async function removeOccupant(assignmentId: number, idempotencyKey?: string): Promise<RoomAnswer> {
  const result = await api.delete<unknown>(`${BASE}/assignments/${assignmentId}`, { idempotencyKey });
  return parseRoomAnswer(result.data);
}

/** Makes an occupant the captain of the room. The server tells them and their roommates, once per key. */
export async function setCaptain(roomId: number, assignmentId: number, idempotencyKey?: string): Promise<RoomAnswer> {
  const result = await api.put<unknown>(`${BASE}/rooms/${roomId}/leader`, { assignment_id: assignmentId }, { idempotencyKey });
  return parseRoomAnswer(result.data);
}

/** Takes the captaincy off the room without choosing a replacement. */
export async function removeCaptain(roomId: number, idempotencyKey?: string): Promise<RoomAnswer> {
  const result = await api.delete<unknown>(`${BASE}/rooms/${roomId}/leader`, { idempotencyKey });
  return parseRoomAnswer(result.data);
}

/** Attaches a photo to a room (multipart field `photo`). It is visible for a week. */
export async function uploadPhoto(roomId: number, image: FormFileSource, idempotencyKey?: string): Promise<RoomAnswer> {
  const form = new FormData();
  appendFile(form, 'photo', image);
  const result = await api.upload<unknown>(`${BASE}/rooms/${roomId}/photos`, form, { idempotencyKey });
  return parseRoomAnswer(result.data);
}

/** Removes a photo before it expires. */
export async function deletePhoto(photoId: number, idempotencyKey?: string): Promise<RoomAnswer> {
  const result = await api.delete<unknown>(`${BASE}/photos/${photoId}`, { idempotencyKey });
  return parseRoomAnswer(result.data);
}

/** The weekly rotation, now. The answer is a sentence only: the rooms are read again. */
export async function rotateCaptains(idempotencyKey?: string): Promise<MessageAnswer> {
  const result = await api.post<unknown>(`${BASE}/rotate-leaders`, {}, { idempotencyKey });
  return parseMessageAnswer(result.data);
}
