/**
 * Picking and sending a picture for the league (NL-07 the team logo, NL-08 the trophy photo).
 *
 * The server takes a JPG, PNG or WebP of up to 4096 KB for a logo and 8192 KB for the trophy (the website's own limits).
 * The picture is shrunk on the phone first (`pickImage`: longest edge 1600 pixels, JPEG), so an ordinary photo is far below
 * both. The limit is still told to the person before they choose, and checked against the shrunk file before anything is
 * sent, so a refusal never costs an upload.
 */
import { appendFile, discardPicked, isDenied, isPicked, pickImage } from '@/lib/files';

import { LOGO_MAX_BYTES, TROPHY_MAX_BYTES, type WriteAnswer } from './schemas';

export interface PictureLimit {
  bytes: number;
  /** "4 MB": how the limit is written for the person. */
  label: string;
}

export const LOGO_LIMIT: PictureLimit = { bytes: LOGO_MAX_BYTES, label: '4 MB' };
export const TROPHY_LIMIT: PictureLimit = { bytes: TROPHY_MAX_BYTES, label: '8 MB' };

/** What is said before the person chooses a picture: the kinds the server takes and the size it takes. */
export function limitHint(limit: PictureLimit): string {
  return `JPG, PNG or WebP, up to ${limit.label}.`;
}

/** What is said when the chosen picture is above the limit. */
export function tooLargeSentence(limit: PictureLimit): string {
  return `That picture is larger than ${limit.label}. Choose a smaller one.`;
}

export const DENIED_SENTENCE = 'Allow CoraFlow to use your photos in Settings, then try again.';

export type PictureOutcome = { kind: 'sent'; answer: WriteAnswer } | { kind: 'canceled' } | { kind: 'denied' };

/**
 * Lets the person choose a picture from their library, then sends it as the form part "image".
 *
 * Resolves `canceled` when the picker was closed and `denied` when the photo permission was refused (nothing is sent in
 * either case). Throws what the pick or the upload threw: a `FileError` whose sentence is the size message, or the `ApiError`
 * of the write, so the caller can handle a 409 and show a failure the same way as for any other write. The picked copy is
 * deleted afterwards, sent or not.
 */
export async function pickAndSend(limit: PictureLimit, send: (form: FormData) => Promise<WriteAnswer>): Promise<PictureOutcome> {
  const picked = await pickImage({ source: 'library', maxBytes: limit.bytes, tooLargeMessage: tooLargeSentence(limit) });
  if (isDenied(picked)) return { kind: 'denied' };
  if (!isPicked(picked)) return { kind: 'canceled' };
  try {
    const form = new FormData();
    appendFile(form, 'image', picked);
    return { kind: 'sent', answer: await send(form) };
  } finally {
    discardPicked(picked.uri);
  }
}
