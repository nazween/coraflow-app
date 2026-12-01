/**
 * The words of My Room, as plain functions so they can be read without a screen: the room's name and its share line, who this
 * week's captain is and which week it is, how a roommate reads to a screen reader, and when a photo goes away. The sentences
 * themselves are plain English in the components; these only join the server's facts.
 *
 * Every date is Maldives time (the datetime kit and `@/lib/format`), whatever zone the phone is set to.
 */
import { addDays, formatRange, nowMvt, startOfWeek, ymd } from '@/features/datetime';
import { formatDate, formatDateTime } from '@/lib/format';

import type { MyRoom, RoomCaptain, Roommate, RoomPhoto } from './types';

export const MY_ROOM_TITLE = 'My Room';
/** The small line over the room's name on the hero card. */
export const EYEBROW = 'Your room';
export const NO_ROOM_TITLE = 'No room assigned yet';
export const NO_ROOM_MESSAGE = 'Once HR allocates you a room, it will show up here.';

export const CAPTAIN_WORD = 'Captain';
export const YOU_WORD = 'You';
export const EXTERNAL_WORD = 'External';

export const ROOMMATES_TITLE = 'Roommates';
export const PHOTOS_TITLE = 'Room photos';
/** Under the photos: the website's "photos disappear after 1 week". */
export const PHOTOS_NOTE = 'Photos disappear after a week.';
export const NO_PHOTOS_TITLE = 'No photos yet';
export const NO_PHOTOS_MESSAGE = 'Photos added to your room show up here for a week.';
/** What the website says a captain does (the captain block repeats it). */
export const CAPTAIN_DUTY = 'Responsible for cleaning and reporting room issues';

/** A label that ends in one bracketed part: "Room A-07 (Block A)". */
const LABEL_PARTS = /^(.*?)\s*\(([^()]*)\)$/;

/**
 * Splits the label the server sends into the room and its block: {main: "Room A-07", block: "Block A"}. A label with no
 * bracketed part, or one that is only a bracketed part, is the whole name and has no block part.
 */
export function splitRoomLabel(label: string): { main: string; block: string | null } {
  const text = label.trim();
  const match = LABEL_PARTS.exec(text);
  if (!match) return { main: text, block: null };
  const main = match[1].trim();
  if (main === '') return { main: text, block: null };
  const block = match[2].trim();
  return { main, block: block === '' ? null : block };
}

/** The room's name on the screen: the label without its block part, because the block is on the next line. */
export function roomTitle(room: Pick<MyRoom, 'label'>): string {
  return splitRoomLabel(room.label).main;
}

function blockText(block: string | null | undefined): string | null {
  const text = block?.trim() ?? '';
  return text === '' ? null : `Block ${text}`;
}

function capacityText(capacity: number | null | undefined): string | null {
  if (capacity === null || capacity === undefined) return null;
  return `${capacity} share`;
}

/** "Block A · 3 share", as the website writes it. Only the part that is known; "" when neither is. */
export function shareLine(room: Pick<MyRoom, 'block' | 'capacity'>): string {
  return [blockText(room.block), capacityText(room.capacity)].filter(Boolean).join(' · ');
}

/** The whole room for a screen reader, in one line: "Room A-07, Block A, 3 share". */
export function roomSpoken(room: Pick<MyRoom, 'label' | 'block' | 'capacity'>): string {
  return [roomTitle(room), blockText(room.block), capacityText(room.capacity)].filter(Boolean).join(', ');
}

/** "You are this week's captain" for the person themselves, "<name> is this week's captain" for anybody else. */
export function captainTitle(captain: Pick<RoomCaptain, 'name' | 'isMe'>): string {
  return captain.isMe ? "You are this week's captain" : `${captain.name} is this week's captain`;
}

/**
 * "Mon 23 Nov to Sun 29 Nov": the week of the captain, Monday to Sunday, in Maldives time. The year is written only when the
 * week crosses New Year. `now` is the clock in epoch milliseconds (tests pass one).
 */
export function weekRange(now?: number): string {
  const monday = startOfWeek(now ?? nowMvt());
  const sunday = addDays(monday, 6);
  return formatRange(ymd(monday), ymd(sunday));
}

/** What the captain does, and the week: "Responsible for cleaning and reporting room issues · Mon 23 Nov to Sun 29 Nov". */
export function captainDutyLine(now?: number): string {
  return `${CAPTAIN_DUTY} · ${weekRange(now)}`;
}

/** A roommate as one sentence: "Test Person 0002, you, Laundry, captain". A part that is not true is left out. */
export function roommateLabel(mate: Roommate): string {
  return [mate.name, mate.isMe ? 'you' : null, mate.department, mate.isCaptain ? 'captain' : null, mate.isGuest ? 'external' : null]
    .filter(Boolean)
    .join(', ');
}

/** How long a photo stays: "5 days left", "1 day left", "Expires today", or "" when the server says nothing. */
export function expiresInText(days: number | null | undefined): string {
  if (days === null || days === undefined || !Number.isFinite(days) || days < 0) return '';
  if (days === 0) return 'Expires today';
  const whole = Math.floor(days);
  return whole === 1 ? '1 day left' : `${whole} days left`;
}

/** The day a photo was added ("23 Nov"; the year only when it is not this year), or "" when unknown. */
function photoDay(photo: RoomPhoto, now?: number): string {
  return photo.uploadedAt ? formatDate(photo.uploadedAt, { year: 'auto', now }) : '';
}

/** The line under a tile in the strip: "23 Nov · 5 days left". */
export function photoCaption(photo: RoomPhoto, now?: number): string {
  return [photoDay(photo, now), expiresInText(photo.expiresInDays)].filter(Boolean).join(' · ');
}

/** What a screen reader says for a tile: "Photo 1 of 2, 23 Nov, 5 days left". */
export function photoLabel(photo: RoomPhoto, index: number, total: number, now?: number): string {
  return [`Photo ${index + 1} of ${total}`, photoDay(photo, now), expiresInText(photo.expiresInDays)].filter(Boolean).join(', ');
}

/** The line under the photo in the full-screen view: "23 Nov, 10:00 · by Test Person 0001". */
export function photoCredit(photo: RoomPhoto, now?: number): string {
  if (!photo.uploadedAt) return '';
  const when = formatDateTime(photo.uploadedAt, { year: 'auto', now });
  if (when === '') return '';
  return photo.uploadedByName ? `${when} · by ${photo.uploadedByName}` : when;
}
