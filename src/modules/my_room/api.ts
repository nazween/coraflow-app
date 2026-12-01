/**
 * The one call of the My Room module (wave C plan section 9, parity row ACC-14). The answer is checked with a zod schema and
 * mapped to the shape the screen uses before anything else sees it.
 *
 *   GET /me/room    the signed-in person's room, its captain, its roommates and its photos; {room: null} without a room
 *
 * It is read only: nothing in the app writes a room.
 */
import { ApiError, api, type ApiMeta } from '@/lib/api';

import { myRoomAnswerSchema, type MyRoomAnswer } from './schemas';
import type { MyRoom } from './types';

/**
 * The message of the error thrown when the portal's answer is not the shape of the contract. It is not what the error card
 * says: the card shows the kit's own sentence for `server_error` ("Something went wrong on our side. Try again in a moment.").
 * The message travels with the error only.
 */
export const UNREADABLE_ROOM_MESSAGE = "We couldn't read your room. Try again in a moment.";

/**
 * Turns the checked answer into the shape the screen uses: `null` for a person without a room. Exported for the tests.
 *
 * A room with a number but no label is named "Room <number>", the way the website builds its label.
 */
export function toMyRoom(answer: MyRoomAnswer): MyRoom | null {
  const room = answer.room;
  if (!room) return null;

  return {
    id: room.id,
    block: room.block,
    roomNumber: room.room_number,
    label: room.label ?? `Room ${room.room_number ?? ''}`.trim(),
    capacity: room.capacity ?? null,
    flagLabel: room.flag_label,
    notes: room.notes,
    captainEnabled: room.captain_enabled,
    captain: room.captain === null ? null : { name: room.captain.name, isMe: room.captain.is_me },
    roommates: room.roommates.map((mate) => ({
      name: mate.name,
      department: mate.department,
      isCaptain: mate.is_captain,
      isGuest: mate.is_guest,
      isMe: mate.is_me,
    })),
    photos: room.photos.map((photo) => ({
      id: photo.id,
      url: photo.url,
      uploadedAt: photo.uploaded_at,
      uploadedByName: photo.uploaded_by_name,
      expiresInDays: photo.expires_in_days ?? null,
    })),
  };
}

/**
 * Reads the room. `data` is the room, or null for a person without one. An answer that is not the contract fails the load with
 * the code `server_error` (the error card puts it into words with the kit's sentence, and it is not retried behind the person's
 * back), so a wrong room is never shown in place of a failed read.
 */
export async function fetchMyRoom(signal?: AbortSignal): Promise<{ data: MyRoom | null; meta: ApiMeta }> {
  const result = await api.get<unknown>('/me/room', { signal });
  const parsed = myRoomAnswerSchema.safeParse(result.data);
  if (!parsed.success) {
    throw new ApiError({ status: 0, code: 'server_error', message: UNREADABLE_ROOM_MESSAGE });
  }
  return { data: toMyRoom(parsed.data), meta: result.meta };
}
