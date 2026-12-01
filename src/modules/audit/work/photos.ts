/**
 * The photos a form uploads before the record is saved (task C-APP-AUD-03): the state the operations kit's PhotoStrip needs, and the
 * upload behind it. Online only, like every write of this task: a photo that could not be sent stays in the strip as "Upload failed"
 * with a Retry, and nothing is queued.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import type { PhotoState, StripPhoto } from '@/features/opskit';
import { usePortalPhotos } from '@/lib/api';
import { discardPicked, type PickedImage } from '@/lib/files';
import { errorSentence, toast, type ErrorLike } from '@/ui';

import { uploadWorkPhoto, type WorkPhotoType } from './api';
import { useKeptKey } from './hooks';

/** A photo of a form: the file the person took, and where its upload is. */
export interface NewPhoto {
  /** The file's own address: the same for the life of the photo. */
  id: string;
  /** The file while it is being sent, then the server's address of it. */
  uri: string;
  state: PhotoState;
  /** The row the server made (`photo_id`): an issue photo has one, an action photo has none. */
  photoId: number | null;
  image: PickedImage;
}

/** The most photos one form attaches, so one record cannot carry a whole photo library. */
export const MAX_FORM_PHOTOS = 9;

/** What the app says when the whole upload was over the server's limit (413, reason `too_large`). */
export const TOO_LARGE_MESSAGE = 'That file is too large.';

/**
 * The sentence for a photo the server refused: its own sentence about the file (`error.fields.file`, "File too large. Maximum 10MB",
 * "Invalid file type..."), which says more than the envelope's "Please check the form."; then "That file is too large" for a request that
 * was over the limit as a whole; and otherwise the error's own sentence. It never answers an empty text.
 */
export function photoRefusalSentence(error: unknown): string {
  const source = typeof error === 'object' && error !== null ? (error as { fields?: unknown; reason?: unknown }) : {};
  const fields = typeof source.fields === 'object' && source.fields !== null ? (source.fields as Record<string, unknown>) : {};
  const file = fields.file;
  const sentence = Array.isArray(file) ? file.find((line) => typeof line === 'string' && line.trim() !== '') : typeof file === 'string' ? file : undefined;
  if (typeof sentence === 'string' && sentence.trim() !== '') return sentence;
  if (source.reason === 'too_large') return TOO_LARGE_MESSAGE;
  return errorSentence(error as ErrorLike);
}

/**
 * The uploads of one form.
 *
 *   const photos = useWorkPhotos('issue_photo');
 *   <PhotoStrip photos={photos.strip} onAdd={photos.add} onRemove={photos.remove} onRetry={photos.retry} />
 *   saveIssue(values, { photoIds: photos.ids })
 *
 * A photo goes in as "uploading" the moment it is picked and becomes "done" or "failed" as the server answers. `ids` are the rows the
 * server made, for `photo_ids` of `save_issue`. Call `discard()` when the form closes, so a file that was never linked is removed
 * from the phone.
 */
export function useWorkPhotos(type: WorkPhotoType) {
  const { keyed, forget } = useKeptKey();
  const [photos, setPhotos] = useState<NewPhoto[]>([]);
  const latest = useRef(photos);
  useEffect(() => {
    latest.current = photos;
  }, [photos]);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const send = useCallback(
    async (photo: NewPhoto) => {
      setPhotos((list) => list.map((entry) => (entry.id === photo.id ? { ...entry, state: 'uploading' } : entry)));
      try {
        // The same photo, sent again after a lost answer, is the same request under the same key: the server replays the first upload.
        // Two photos picked apart have a key each, also when their files look alike.
        const payload = { type, id: photo.id, name: photo.image.name, size: photo.image.size };
        const result = await keyed(payload, (key) => uploadWorkPhoto(photo.image, type, key));
        // Stored: a later upload never goes out under this key.
        forget(payload);
        if (alive.current) {
          setPhotos((list) => list.map((entry) => (entry.id === photo.id ? { ...entry, state: 'done', photoId: result.photo_id, uri: result.url } : entry)));
        }
        void discardPicked(photo.image.uri);
      } catch (error) {
        // The server's sentence about the file is said once; the tile keeps the photo with a Retry.
        if (alive.current) setPhotos((list) => list.map((entry) => (entry.id === photo.id ? { ...entry, state: 'failed' } : entry)));
        toast({ message: photoRefusalSentence(error), tone: 'danger' });
      }
    },
    [keyed, forget, type],
  );

  const add = useCallback(
    (image: PickedImage) => {
      const photo: NewPhoto = { id: image.uri, uri: image.uri, state: 'uploading', photoId: null, image };
      setPhotos((list) => [...list, photo]);
      void send(photo);
    },
    [send],
  );

  /** Sends a failed photo again (the strip's Retry). */
  const retry = useCallback(
    (photo: StripPhoto) => {
      const found = latest.current.find((entry) => entry.id === photo.id);
      if (found && found.state === 'failed') void send(found);
    },
    [send],
  );

  const remove = useCallback((photo: StripPhoto) => {
    const found = latest.current.find((entry) => entry.id === photo.id);
    if (found) void discardPicked(found.image.uri);
    setPhotos((list) => list.filter((entry) => entry.id !== photo.id));
  }, []);

  /** Forgets every photo and removes the files that are still only on the phone. For a form that closed without saving. */
  const discard = useCallback(() => {
    for (const entry of latest.current) void discardPicked(entry.image.uri);
    setPhotos([]);
  }, []);

  // A photo that was sent shows the server's copy of it, which is on the portal: it needs the person's headers, as every portal picture does.
  const strip: StripPhoto[] = usePortalPhotos(photos.map((photo, index): StripPhoto => ({ id: photo.id, uri: photo.uri, state: photo.state, label: `New photo ${index + 1}` })));

  return {
    strip,
    add,
    retry,
    remove,
    discard,
    /** The ids of the rows the server made, for `photo_ids`. */
    ids: photos.flatMap((photo) => (photo.state === 'done' && photo.photoId !== null ? [photo.photoId] : [])),
    /** True while a photo is on its way: a save waits for it. */
    uploading: photos.some((photo) => photo.state === 'uploading'),
    /** True when one could not be sent. */
    failed: photos.some((photo) => photo.state === 'failed'),
  };
}
