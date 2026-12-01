/**
 * What the Feed actions check and read (wave A plan 3.2): the rules of a new post and of an edit, the YouTube link test, the
 * server's field errors mapped onto the sheet, and the answers of the reactors and translate calls.
 *
 * The same rule as everywhere in the module: make a value safe, do not fail. A reactor row that does not fit is left out of
 * the list; a translation answer that has no text is "not available". Nothing here logs a name or a text.
 */
import { z } from 'zod';

import type { PickedImage } from '@/lib/files';

import { YOUTUBE_ID } from '../schemas';

/** The server's limits (wave A plan 3.2): a post is at most 5000 characters and carries at most 10 photos. */
export const MAX_BODY = 5000;
export const MAX_PHOTOS = 10;
/** The counter under the text shows from this many characters left. */
export const COUNTER_FROM = 500;

export const NOTHING_TO_POST = 'Write something, add a photo or add a YouTube link.';
export const BAD_YOUTUBE = "That doesn't look like a YouTube link.";
export const EMPTY_EDIT = 'Write something first.';
/**
 * The server keeps a valid link and drops the pictures sent with it (FeedPostWriteController::store, like the website), so
 * the sheet refuses the pair before anything is uploaded instead of letting the photos vanish without a word.
 */
export const PHOTOS_OR_LINK = 'A post can have photos or a YouTube link, not both.';
/** Under the link while photos are attached, so the rule is known before Post is pressed. */
export const LINK_WITH_PHOTOS_HINT = 'Remove the photos to add a link instead.';

// ---------------------------------------------------------------------------------------------------------
// The YouTube link
// ---------------------------------------------------------------------------------------------------------

/** `youtu.be/<id>`, and the long host youtube.com (with www., m. or music.). The server does not take youtube-nocookie.com. */
const SHORT_ADDRESS = /^(?:https?:\/\/)?youtu\.be\/([^?#/\s]+)/i;
const LONG_ADDRESS = /^(?:https?:\/\/)?(?:www\.|m\.|music\.)?youtube\.com\/(.+)$/i;
/** After the host: `watch?...v=<id>`, or `embed/<id>` and `shorts/<id>`. */
const WATCH_PAGE = /^watch\?(?:[^#]*&)?v=([^&#]+)/i;
const PATH_PAGE = /^(?:embed|shorts)\/([^?#/]+)/i;

/**
 * The 11-character video id of a YouTube address, or null. It accepts the four shapes the server accepts: `watch?v=`,
 * `youtu.be/`, `embed/` and `shorts/`, on the usual hosts, with or without `https://`. Anything else (another site, a
 * channel page, text) is null, so the sheet can say so before anything is sent.
 */
export function youtubeIdOf(raw: string): string | null {
  const address = raw.trim();
  if (address === '' || /\s/.test(address)) return null;
  const short = SHORT_ADDRESS.exec(address);
  const rest = short ? null : (LONG_ADDRESS.exec(address)?.[1] ?? null);
  const found = short ? short[1] : rest === null ? null : (WATCH_PAGE.exec(rest) ?? PATH_PAGE.exec(rest))?.[1];
  return found !== undefined && found !== null && YOUTUBE_ID.test(found) ? found : null;
}

// ---------------------------------------------------------------------------------------------------------
// The new post
// ---------------------------------------------------------------------------------------------------------

/** What the compose sheet holds: the text, the pasted link and the photos picked so far. */
export interface ComposeValues {
  body: string;
  youtube: string;
  photos: PickedImage[];
}

function isPhoto(value: unknown): value is PickedImage {
  return typeof value === 'object' && value !== null && typeof (value as PickedImage).uri === 'string' && (value as PickedImage).uri !== '';
}

/**
 * The rule of a new post: text, or a photo, or a link; the text at most 5000 characters; at most 10 photos; a link that is
 * not blank must be a YouTube address; photos and a link do not go together (the server would keep the link and drop the
 * photos). The "nothing to post" sentence sits under the text box, the photos-or-link one under the link.
 */
export const composeSchema = z
  .object({
    body: z.string().max(MAX_BODY, `Keep it under ${MAX_BODY} characters.`),
    youtube: z.string(),
    photos: z.array(z.custom<PickedImage>(isPhoto)).max(MAX_PHOTOS, `Add up to ${MAX_PHOTOS} photos.`),
  })
  .superRefine((values, ctx) => {
    const link = values.youtube.trim();
    if (link !== '' && youtubeIdOf(link) === null) ctx.addIssue({ code: 'custom', path: ['youtube'], message: BAD_YOUTUBE });
    else if (link !== '' && values.photos.length > 0) ctx.addIssue({ code: 'custom', path: ['youtube'], message: PHOTOS_OR_LINK });
    if (values.body.trim() === '' && values.photos.length === 0 && link === '') {
      ctx.addIssue({ code: 'custom', path: ['body'], message: NOTHING_TO_POST });
    }
  });

/** The rule of an edit: only the text changes, and it cannot be emptied (a post with no text and no media has no point). */
export const editSchema = z.object({
  body: z.string().trim().min(1, EMPTY_EDIT).max(MAX_BODY, `Keep it under ${MAX_BODY} characters.`),
});

export type EditValues = z.infer<typeof editSchema>;

/** How many characters are left, or null while it is still far from the limit (the counter is shown near it). */
export function charactersLeft(text: string): number | null {
  const left = MAX_BODY - text.length;
  return left <= COUNTER_FROM ? Math.max(0, left) : null;
}

/** "120 characters left", "1 character left". */
export function counterText(left: number): string {
  return left === 1 ? '1 character left' : `${left} characters left`;
}

// ---------------------------------------------------------------------------------------------------------
// The server's field errors
// ---------------------------------------------------------------------------------------------------------

export interface ComposeFieldErrors {
  body?: string;
  youtube?: string;
  photos?: string;
  /** Any other field the server named: shown above the button. */
  form?: string;
}

/**
 * The 422 `fields` of `POST /feed/posts`, by the sheet's own names: `body` stays, `youtube_url` is the link, every
 * `media` or `media.<n>` is the photos. The first sentence of a field is the one shown.
 */
export function composeFieldErrors(fields: Record<string, string[]> | undefined): ComposeFieldErrors {
  const out: ComposeFieldErrors = {};
  for (const [name, messages] of Object.entries(fields ?? {})) {
    const first = Array.isArray(messages) ? messages.find((message) => typeof message === 'string' && message.trim() !== '') : undefined;
    if (first === undefined) continue;
    if (name === 'body') out.body ??= first;
    else if (name === 'youtube_url') out.youtube ??= first;
    else if (name === 'media' || name.startsWith('media.')) out.photos ??= first;
    else out.form ??= first;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Who gave a heart
// ---------------------------------------------------------------------------------------------------------

export interface Reactor {
  id: number;
  staff_id: string | null;
  /** "A colleague" when the server sent none. */
  name: string;
  avatar_url: string | null;
  department: string | null;
  /** ISO 8601, or null. */
  reacted_at: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function webUrl(value: unknown): string | null {
  return typeof value === 'string' && /^https?:\/\/[^\s]+$/i.test(value.trim()) ? value.trim() : null;
}

/** `GET /feed/items/{key}/reactors`: `[{person: {id, staff_id, name, avatar_url, department}, reacted_at}]`. A row without a person is left out. */
export function parseReactors(raw: unknown): Reactor[] {
  if (!Array.isArray(raw)) throw new TypeError('The reactors answer is not a list');
  const rows: Reactor[] = [];
  for (const row of raw) {
    if (!isRecord(row) || !isRecord(row.person)) continue;
    const person = row.person;
    const id = typeof person.id === 'number' && Number.isFinite(person.id) ? person.id : null;
    if (id === null) continue;
    rows.push({
      id,
      staff_id: text(person.staff_id),
      name: text(person.name) ?? 'A colleague',
      avatar_url: webUrl(person.avatar_url),
      department: text(person.department),
      reacted_at: text(row.reacted_at),
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------------------
// Translate
// ---------------------------------------------------------------------------------------------------------

export interface Translation {
  text: string;
  source_language: string | null;
  target_language: string | null;
}

/** `POST /feed/translate`: `{translated_text, source_language, target_language}`. An answer with no text is null. */
export function parseTranslation(raw: unknown): Translation | null {
  if (!isRecord(raw)) return null;
  const translated = text(raw.translated_text);
  if (translated === null) return null;
  return { text: translated, source_language: text(raw.source_language), target_language: text(raw.target_language) };
}
