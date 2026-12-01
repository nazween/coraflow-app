import React from 'react';

import { Banner } from '@/ui';

import type { Reminder, Room } from '../schemas';

export interface ReminderBannerProps {
  remind: Reminder;
}

/**
 * The reminder as the screen shows it now. The server counts a room as still to log until its visit of that service is Done (no visit,
 * or a visit still in progress), and it said which rooms those were when the rooms were read. A room that is Done since, on this phone
 * (the card is laid over the answer at once) or on another, leaves the list without waiting for the next read: the banner and the
 * outlines then agree with the cards under them. A room is never added: only the server knows a visit was reset.
 */
export function stillToLog(remind: Reminder, rooms: readonly Room[]): Reminder {
  const done = new Set(rooms.filter((room) => room.visits[remind.slot]?.state === 'completed').map((room) => room.room_no));
  return done.size === 0 ? remind : { ...remind, rooms: remind.rooms.filter((roomNo) => !done.has(roomNo)) };
}

/** "Morning log reminder": what a log reminder push opened the screen for. */
export function reminderTitle(remind: Reminder): string {
  return `${remind.slot === 'evening' ? 'Evening' : 'Morning'} log reminder`;
}

export function reminderMessage(remind: Reminder): string {
  const service = remind.slot === 'evening' ? 'evening' : 'morning';
  if (remind.closed) {
    return remind.cutoff ? `The ${service} log closed at ${remind.cutoff}.` : `The ${service} log has closed.`;
  }
  const n = remind.rooms.length;
  if (n === 0) return `Every room is logged for the ${service} service.`;
  const rooms = `${n} ${n === 1 ? 'room is' : 'rooms are'} still to log`;
  const outlined = n === 1 ? 'It is outlined below.' : 'They are outlined below.';
  return remind.cutoff ? `${rooms} by ${remind.cutoff}. ${outlined}` : `${rooms}. ${outlined}`;
}

/**
 * The banner of a log reminder (`/m/hk?remind=morning|evening`): which service, how many rooms the server says are still not logged and
 * the cut-off. The rooms themselves are outlined in the list (`RoomCard`'s `reminded`).
 */
export function ReminderBanner({ remind }: ReminderBannerProps) {
  const done = !remind.closed && remind.rooms.length === 0;
  return (
    <Banner
      testID="hk-reminder"
      tone={remind.closed ? 'danger' : done ? 'ok' : 'warn'}
      icon={done ? 'check-circle' : 'clock'}
      title={reminderTitle(remind)}
      message={reminderMessage(remind)}
    />
  );
}
