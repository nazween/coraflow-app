/**
 * The mapped rooms the tests start from, built the way the app builds them: the portal's answer, checked and mapped. Tests only.
 */
import { toMyRoom } from '../api';
import { myRoomAnswerSchema } from '../schemas';
import type { MyRoom } from '../types';
import { answer, iAmCaptainAnswer, roomAnswer, twoShareAnswer } from './portal';

function map(body: unknown): MyRoom {
  return toMyRoom(myRoomAnswerSchema.parse(body)) as MyRoom;
}

/** Room A-07, three share, a captain who is somebody else, an external guest and two photos. */
export const MY_ROOM = map(answer());

/** The same room where the person themselves is this week's captain. */
export const I_AM_CAPTAIN = map(answer(iAmCaptainAnswer()));

/** A room of two: no captain, no photos. */
export const TWO_SHARE = map(answer(twoShareAnswer()));

/** Room A-07 with a flag and a note. */
export const FLAGGED_ROOM = map(answer(roomAnswer({ notes: 'Sea view, near the water tanks', flag_label: 'Needs repair' })));
