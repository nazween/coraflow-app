/**
 * The data hooks of the Accommodation screens: the overview, and the writes.
 *
 * Every write here is online only (there is no outbox kind: housing is changed with the answer in front of the manager). A write
 * asks for a connection at the moment of the press, runs once at a time, shows the server's own sentence as a toast on success and
 * on refusal, and puts the room from the answer into the cached overview, so the screen never reloads the whole list for it.
 * The exceptions are named where they happen: a move (the room the person left is out of date) and Rotate captains (the answer is
 * a sentence only) read the overview again in the background, and so does a refusal, which means the screen was out of date.
 *
 * Each write keeps its Idempotency-Key while the server has not answered it, for five minutes (`retryKey.ts`). A press after a
 * lost answer is therefore the same request again, and the server replays its first answer: nobody is told twice and no photo is
 * stored twice. A write that goes through forgets the held keys of the other writes on the same room, block or person, so a
 * replay never follows a change made in between; and a try that reused a key reads the overview again, because the replayed
 * room is the room as it was at the first try.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import { isApiError } from '@/lib/api';
import { discardPicked, type PickedImage } from '@/lib/files';
import { requireOnline } from '@/lib/net';
import { invalidateForNotice, useApiQuery, type ApiPage, type CursorPageMeta } from '@/lib/query';
import { errorSentence, haptic, toast, type ErrorLike } from '@/ui';

import {
  addOccupant,
  createRooms,
  deletePhoto,
  deleteRoom,
  fetchOverview,
  flagRoom,
  removeCaptain,
  removeOccupant,
  rotateCaptains,
  setCaptain,
  updateRoom,
  uploadPhoto,
} from './api';
import { withRoom, withRooms, withoutPerson, withoutRoom } from './cache';
import { isMove, photoProblem, UNREADABLE_ANSWER } from './format';
import { overviewKey, overviewNoticeKeys } from './keys';
import { ANY, useRetryKeys, type Write } from './retryKey';
import {
  createRoomBody,
  updateRoomBody,
  type Candidate,
  type NewRoomFormValues,
  type Occupant,
  type Overview,
  type Room,
  type RoomFormValues,
  type RoomPhoto,
} from './schemas';

type OverviewPage = ApiPage<Overview, CursorPageMeta>;

/** The overview as a screen reads it: the data without its envelope. */
export function useOverview(enabled: boolean) {
  return useApiQuery<Overview, CursorPageMeta, Overview>(overviewKey(), ({ signal }) => fetchOverview(signal), {
    enabled,
    select: (page) => page.data,
  });
}

/** Changes the cached overview, when there is one. A screen that has none loaded yet has nothing to patch. */
export function patchOverview(client: QueryClient, change: (overview: Overview) => Overview): void {
  client.setQueryData<OverviewPage>(overviewKey(), (previous) => (previous ? { ...previous, data: change(previous.data) } : previous));
}

/** The overview as the cache holds it right now, or undefined. */
export function cachedOverview(client: QueryClient): Overview | undefined {
  return client.getQueryData<OverviewPage>(overviewKey())?.data;
}

/** A refusal the screen should learn from: the thing it showed is no longer true (full room, room gone, someone else got there first). */
function isRefusal(error: unknown): boolean {
  return isApiError(error) && (error.status === 422 || error.status === 404 || error.status === 409);
}

/** The sentence when a press comes while another write is out: nothing is sent, and the person is told why. */
export const BUSY_SENTENCE = 'Another change is being sent. Try again when it has finished.';

/** The scopes of a write (`retryKey.ts`): what it changes. */
const roomScope = (id: number) => `room:${id}`;
const blockScope = (block: string) => `block:${block}`;
const personScope = (staffId: string) => `person:${staffId}`;

/** A write that went through (`ok`), or what the server refused it with (`error`), so that a form can put it under its fields. */
export interface WriteResult {
  ok: boolean;
  error: unknown;
}

/** What `run` reports: whether the write went through. A refusal and a missing connection are both `false`. */
export interface Writes {
  /** The name of the write that is running ("flag", "occupant" ...), or null. The screen greys its controls while it is set. */
  busy: string | null;
  /** Reads the overview again in the background. */
  refresh: () => void;
  addStaff: (room: Room, person: Candidate) => Promise<boolean>;
  /** Adds an external guest. `error` is the refusal, so that the guest sheet can show it under the name. */
  addGuest: (room: Room, name: string) => Promise<WriteResult>;
  remove: (room: Room, occupant: Occupant) => Promise<boolean>;
  makeCaptain: (room: Room, occupant: Occupant) => Promise<boolean>;
  clearCaptain: (room: Room) => Promise<boolean>;
  saveFlag: (room: Room, label: string | null) => Promise<boolean>;
  /** Saves the edit sheet. `error` is the refusal, so that the sheet can show it under the field it names. */
  saveRoom: (room: Room, values: RoomFormValues) => Promise<WriteResult>;
  removeRoom: (room: Room) => Promise<boolean>;
  sendPhoto: (room: Room, image: PickedImage) => Promise<boolean>;
  removePhoto: (room: Room, photo: RoomPhoto) => Promise<boolean>;
  rotate: () => Promise<boolean>;
  /** Adds one room or a range. `error` is what the server refused with, so that the form can put its messages under the fields. */
  create: (values: NewRoomFormValues) => Promise<{ ok: boolean; block: string; error: unknown }>;
}

export interface WritesOptions {
  /**
   * Says what the server answered after a write that went through. The default is a toast. The overview screen asks for the
   * words instead and shows them itself: a sheet that closes or opens takes the toast away, so the sentence has to appear after
   * the sheet that was waiting for the answer has gone.
   */
  announce?: (message: string) => void;
}

/**
 * The writes of the module. One runs at a time: a second press while one is out does nothing. The returned object changes with
 * `busy`, so the controls that read it grey out while a write is out.
 */
export function useWrites(options: WritesOptions = {}): Writes {
  const client = useQueryClient();
  const keys = useRetryKeys();
  const announceRef = useRef(options.announce);
  useEffect(() => {
    announceRef.current = options.announce;
  });
  const [busy, setBusy] = useState<string | null>(null);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(() => {
    void invalidateForNotice(client, overviewNoticeKeys());
  }, [client]);

  const run = useCallback(
    async <T extends { message: string }>(
      name: string,
      work: (idempotencyKey: string | undefined) => Promise<T>,
      apply: (answer: T) => void,
      { reread = false, onError, retry }: { reread?: boolean; onError?: (error: unknown) => void; retry?: Write } = {},
    ): Promise<boolean> => {
      if (lock.current) {
        // A press that came while another write is out sends nothing, and says so instead of doing nothing silently.
        toast({ message: BUSY_SENTENCE, tone: 'info' });
        return false;
      }
      let online = false;
      requireOnline(
        () => {
          online = true;
        },
        { toast },
      );
      if (!online) return false;
      // The key of an earlier try of this write whose answer never came, so that the server answers with its first answer.
      // Such an answer is the room as it was at that first try: the overview is read again after it.
      const replay = retry !== undefined && keys.holds(retry);
      const key = retry === undefined ? undefined : keys.keyFor(retry);
      lock.current = true;
      setBusy(name);
      try {
        const answer = await work(key);
        apply(answer);
        if (retry !== undefined) keys.settle(retry);
        if (reread || replay) refresh();
        void haptic('success');
        const said = answer.message !== '' ? answer.message : 'Done.';
        if (announceRef.current) announceRef.current(said);
        else toast({ message: said, tone: 'success' });
        return true;
      } catch (error) {
        void haptic('error');
        // The server answered for good (a refusal it stores against the key): a next press is a new write.
        if (retry !== undefined) keys.settle(retry, error);
        // An error that is not the server's (its answer could not be read) leaves it unknown whether the write went through.
        const answered = isApiError(error);
        toast({ message: answered ? errorSentence(error as ErrorLike) : UNREADABLE_ANSWER, tone: 'danger' });
        onError?.(error);
        // A refusal means the screen was out of date (the room filled up, was deleted, was changed elsewhere), and so does an
        // answer that could not be read: read the overview again.
        if (!answered || isRefusal(error)) refresh();
        return false;
      } finally {
        lock.current = false;
        if (mounted.current) setBusy(null);
      }
    },
    [keys, refresh],
  );

  /** A write whose answer is the room as it is now (or null after a delete). */
  const roomWrite = useCallback(
    (
      name: string,
      retry: Write,
      work: (idempotencyKey: string | undefined) => Promise<{ message: string; room: Room | null }>,
      { gone, onError }: { gone?: number; onError?: (error: unknown) => void } = {},
    ) =>
      run(
        name,
        work,
        (answer) => {
          if (answer.room) patchOverview(client, (overview) => withRoom(overview, answer.room as Room));
          else if (gone !== undefined) patchOverview(client, (overview) => withoutRoom(overview, gone));
        },
        { retry, onError },
      ),
    [client, run],
  );

  /** A room write whose refusal goes back to the form that sent it. */
  const formWrite = async (
    name: string,
    retry: Write,
    work: (idempotencyKey: string | undefined) => Promise<{ message: string; room: Room | null }>,
  ): Promise<WriteResult> => {
    let failure: unknown = null;
    const ok = await roomWrite(name, retry, work, { onError: (error) => (failure = error) });
    return { ok, error: failure };
  };

  return {
    busy,
    refresh,

    addStaff: (room, person) => {
      const moves = isMove(person, room);
      // A move changes the room the person leaves too.
      const scopes = [roomScope(room.id), personScope(person.staff_id)];
      if (moves && person.current_room_id !== null) scopes.push(roomScope(person.current_room_id));
      return run(
        'occupant',
        (key) => addOccupant(room.id, { user_id: person.id }, key),
        (answer) => {
          patchOverview(client, (overview) => {
            const placed = answer.room ? withRoom(overview, answer.room) : overview;
            return moves && person.current_room_id !== null ? withoutPerson(placed, person.current_room_id, person.staff_id) : placed;
          });
        },
        // The room the person left may have a new captain, and only the server knows who.
        { reread: moves, retry: { id: `occupant:staff:${room.id}:${person.id}`, scopes } },
      );
    },
    addGuest: (room, name) =>
      formWrite('occupant', { id: `occupant:guest:${room.id}:${JSON.stringify(name)}`, scopes: [roomScope(room.id)] }, (key) =>
        addOccupant(room.id, { guest_name: name }, key),
      ),
    remove: (room, occupant) => {
      const scopes = [roomScope(room.id)];
      if (!occupant.is_guest && occupant.staff_id !== '') scopes.push(personScope(occupant.staff_id));
      return roomWrite('occupant', { id: `remove:${occupant.assignment_id}`, scopes }, (key) => removeOccupant(occupant.assignment_id, key));
    },
    makeCaptain: (room, occupant) =>
      roomWrite('captain', { id: `captain:${room.id}:${occupant.assignment_id}`, scopes: [roomScope(room.id)] }, (key) =>
        setCaptain(room.id, occupant.assignment_id, key),
      ),
    clearCaptain: (room) => roomWrite('captain', { id: `captain:remove:${room.id}`, scopes: [roomScope(room.id)] }, (key) => removeCaptain(room.id, key)),
    saveFlag: (room, label) =>
      roomWrite('flag', { id: `flag:${room.id}:${JSON.stringify(label)}`, scopes: [roomScope(room.id)] }, (key) => flagRoom(room.id, label, key)),
    saveRoom: (room, values) => {
      const body = updateRoomBody(values);
      // A new number changes what a range in the block makes or skips.
      return formWrite('room', { id: `room:edit:${room.id}:${JSON.stringify(body)}`, scopes: [roomScope(room.id), blockScope(room.block)] }, (key) =>
        updateRoom(room.id, body, key),
      );
    },
    removeRoom: (room) =>
      roomWrite('room', { id: `room:delete:${room.id}`, scopes: [roomScope(room.id), blockScope(room.block)] }, (key) => deleteRoom(room.id, key), {
        gone: room.id,
      }),

    sendPhoto: async (room, image) => {
      const problem = photoProblem(image);
      if (problem) {
        toast({ message: problem, tone: 'danger' });
        discardPicked(image.uri);
        return false;
      }
      // The server counts an uploaded file as its name and size, so the same photo is the same request under the same key. The key
      // is sticky: another change to the room does not make the same photo a new one, and Retry must not store it twice.
      const ok = await roomWrite('photo', { id: `photo:${room.id}:${JSON.stringify(image.uri)}`, scopes: [roomScope(room.id)], sticky: true }, (key) =>
        uploadPhoto(room.id, image, key),
      );
      // A photo that went is no longer needed on the phone. One that failed stays, so that Retry can send it again.
      if (ok) discardPicked(image.uri);
      return ok;
    },
    removePhoto: (room, photo) => roomWrite('photo', { id: `photo:delete:${photo.id}`, scopes: [roomScope(room.id)] }, (key) => deletePhoto(photo.id, key)),

    rotate: () =>
      run(
        'rotate',
        (key) => rotateCaptains(key),
        () => undefined,
        // The answer is a sentence: every room may have a new captain.
        { reread: true, retry: { id: 'rotate', scopes: [ANY] } },
      ),

    create: async (values) => {
      let failure: unknown = null;
      const body = createRoomBody(values);
      const ok = await run(
        'create',
        (key) => createRooms(body, key),
        (answer) => patchOverview(client, (overview) => withRooms(overview, answer.rooms)),
        // With no overview in the cache yet (the screen was opened by a link) the new rooms have nothing to join: read it.
        {
          reread: cachedOverview(client) === undefined,
          onError: (error) => (failure = error),
          retry: { id: `create:${JSON.stringify(body)}`, scopes: [blockScope(values.block)] },
        },
      );
      return { ok, block: values.block, error: failure };
    },
  };
}

/** A photo this phone is sending or could not send: it is on the phone only, and shows beside the room's photos. */
export interface LocalPhoto {
  id: string;
  roomId: number;
  image: PickedImage;
  state: 'uploading' | 'failed';
}

let localPhotoCount = 0;

/**
 * The photos of this phone that are on their way. The strip shows them with "Uploading" or "Upload failed" and Retry; a photo
 * that went is dropped from here, because the room in the answer now carries it. The list lives in the screen, not in the room
 * sheet, because the sheet gives its place to the picker and the flag sheet and comes back.
 *
 * A photo that failed keeps its copy for Retry. When the screen goes away nobody can press Retry any more, so the copy is
 * deleted then: nothing of this module stays on the phone (the sign-out wipe would take it later anyway).
 */
export function usePhotoUploads(writes: Writes) {
  const [photos, setPhotos] = useState<LocalPhoto[]>([]);
  const mounted = useRef(true);
  // The list as it is right now, for the moment the screen goes away.
  const latest = useRef(photos);
  useEffect(() => {
    latest.current = photos;
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const item of latest.current) {
        // One still being sent is left to `send`: its file is being read, and it goes there when the answer is in.
        if (item.state === 'failed') discardPicked(item.image.uri);
      }
    };
  }, []);

  const set = useCallback((id: string, state: LocalPhoto['state'] | null) => {
    if (!mounted.current) return;
    setPhotos((list) => (state === null ? list.filter((item) => item.id !== id) : list.map((item) => (item.id === id ? { ...item, state } : item))));
  }, []);

  const send = useCallback(
    async (room: Room, image: PickedImage, existingId?: string) => {
      const id = existingId ?? `local-${(localPhotoCount += 1)}`;
      if (existingId) set(id, 'uploading');
      else setPhotos((list) => [...list, { id, roomId: room.id, image, state: 'uploading' }]);
      const ok = await writes.sendPhoto(room, image);
      if (!ok && !mounted.current) discardPicked(image.uri);
      set(id, ok ? null : 'failed');
    },
    [set, writes],
  );

  /** A photo was taken or chosen. One that is too large or not a photo the server takes is refused here, before it is sent. */
  const add = useCallback(
    (room: Room, image: PickedImage) => {
      const problem = photoProblem(image);
      if (problem) {
        void haptic('error');
        toast({ message: problem, tone: 'danger' });
        discardPicked(image.uri);
        return;
      }
      void send(room, image);
    },
    [send],
  );

  /** Sends a failed photo again. */
  const retry = useCallback(
    (room: Room, id: string) => {
      const found = photos.find((item) => item.id === id);
      if (found) void send(room, found.image, id);
    },
    [photos, send],
  );

  /** Gives up on a failed photo. */
  const drop = useCallback(
    (id: string) => {
      const found = photos.find((item) => item.id === id);
      if (found) discardPicked(found.image.uri);
      set(id, null);
    },
    [photos, set],
  );

  return { photos, add, retry, drop };
}
