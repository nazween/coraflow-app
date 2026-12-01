/**
 * The shapes the My Room screen uses: what `api.ts` makes out of the checked answer of `GET /me/room`. The query cache holds
 * these (and the copy on the phone that keeps the room readable offline), so they are plain data: no dates, no functions.
 */

/** One person in the room: a name, a department and three marks. */
export interface Roommate {
  name: string;
  /** The department the portal knows, or null (an external guest has none). */
  department: string | null;
  isCaptain: boolean;
  /** No portal account: added by name, never the captain. */
  isGuest: boolean;
  /** The signed-in person themselves. */
  isMe: boolean;
}

/** This week's captain of the room. */
export interface RoomCaptain {
  name: string;
  isMe: boolean;
}

/** A photo of the room that has not expired yet. */
export interface RoomPhoto {
  /** The server's id as text, for list keys. */
  id: string;
  /** The picture on the portal (a public address; it needs no sign-in). */
  url: string;
  /** When it was added, as the server writes the moment (ISO 8601), or null. */
  uploadedAt: string | null;
  /** Who added it, or null (the account is gone, or nobody is named). */
  uploadedByName: string | null;
  /** Whole days left before it disappears, or null when the server says nothing. */
  expiresInDays: number | null;
}

/** The signed-in person's own room. A person without a room has `null`. */
export interface MyRoom {
  /** The server's id as text. */
  id: string;
  block: string | null;
  roomNumber: string | null;
  /** What the server names the room ("Room A-07 (Block A)"), never empty. */
  label: string;
  /** How many share it, or null when unknown. */
  capacity: number | null;
  /** The website's room flag ("Needs repair"), or null. */
  flagLabel: string | null;
  /** A note on the room, or null. */
  notes: string | null;
  /** False for a room of one or two beds and for an exempt room: it never has a captain. */
  captainEnabled: boolean;
  /** Null when the room has no captain this week. */
  captain: RoomCaptain | null;
  /** Everybody in the room, the person themselves included, in the server's order (the captain first). */
  roommates: Roommate[];
  /** Newest first. */
  photos: RoomPhoto[];
}
