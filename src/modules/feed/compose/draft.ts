/**
 * The draft of a new post (FEED-03), kept in memory so that closing the sheet does not lose what was typed: the text and the
 * pasted link survive until the post goes out, the person signs out, or the app closes. Photos are not kept: they are files in
 * the cache folder, and the sheet removes them when it closes.
 *
 * It also holds the one Idempotency-Key of the compose session. The key stays with the draft, so a post whose answer was lost
 * can be sent again from the same sheet, or after closing and opening it, without the server posting it twice. It is bound to
 * the exact content: change the text, the link or the photos and the next send gets a new key (the server would otherwise
 * refuse the same key with different content).
 */
import { registerWipeHook } from '@/lib/storage';

import type { ComposeValues } from './schemas';

export interface Attempt {
  key: string;
  /** What was sent under the key (see `signatureOf`). */
  signature: string;
}

export interface Draft {
  body: string;
  youtube: string;
  /** The last send that has not been answered for good. Null before the first send and after a successful post. */
  attempt: Attempt | null;
}

const EMPTY: Draft = { body: '', youtube: '', attempt: null };

let draft: Draft = EMPTY;

export function readDraft(): Draft {
  return draft;
}

export function saveDraft(patch: Partial<Draft>): void {
  draft = { ...draft, ...patch };
}

export function clearDraft(): void {
  draft = EMPTY;
}

registerWipeHook('feed.draft', () => clearDraft());

/** A short text that is the same for the same request: the text, the link and the photo files, in order. */
export function signatureOf(values: Pick<ComposeValues, 'body' | 'youtube' | 'photos'>): string {
  return JSON.stringify([values.body.trim(), values.youtube.trim(), values.photos.map((photo) => photo.uri)]);
}
