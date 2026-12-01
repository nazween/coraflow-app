/**
 * The payloads of the Feed endpoints (wave A plan 3.2) and what the app does with a value it did not expect.
 *
 * The rule is "make it safe, do not fail": the Feed is a tab, so one odd card must not blank it. Every field is read on
 * its own; a field that is missing or the wrong kind becomes its quiet default (no text, no picture, no heart, nothing to
 * edit), a picture address that is not http(s) is dropped, an unknown `source` or `type` is kept (the card falls back to
 * plain text), and an entry that has no `key` is left out of the list. Only an answer that is not a list at all is an error.
 *
 * `details` (task X-BE-02) is the structured part of a guest-mentions, trip, event or activity card. It is optional: an entry
 * without it, with `null`, or with something that is not an object or does not fit its type simply has no `details` key
 * (the card then draws its text, as before). Its inner keys are read one by one and the ones this file does not know are
 * dropped, so a server that adds a key later does not break the parse.
 *
 * Nothing here logs or keeps a name beyond the parsed value.
 */
import { z } from 'zod';

import type {
  FeedAuthor,
  FeedCan,
  FeedDetails,
  FeedItem,
  FeedJoin,
  FeedLeaderboardEntry,
  FeedLink,
  FeedMedia,
  FeedMentionsDetails,
  FeedPerson,
  FeedPlanDetails,
  FeedReactions,
  InstagramTile,
  ReactionMap,
} from './types';

// ---------------------------------------------------------------------------------------------------------
// Small tolerant parts
// ---------------------------------------------------------------------------------------------------------

/**
 * A value read leniently: it may be missing (zod 4 asks for every key of an object unless the value accepts `undefined`) and
 * it may be anything; `read` turns it into the safe value.
 */
function lenient<T>(read: (value: unknown) => T) {
  return z.unknown().optional().transform(read);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Text, or null when it is missing, not text, or only blanks. The text itself is kept as sent. */
const nullableText = lenient((value): string | null => (typeof value === 'string' && value.trim() !== '' ? value : null));

/** Text, or '' (a name that is missing). */
const plainText = lenient((value): string => (typeof value === 'string' ? value.trim() : ''));

const flag = lenient((value): boolean => value === true || value === 1 || value === '1' || value === 'true');

/** A whole number of at least 0; anything else counts as 0. */
const count = lenient((value): number => (typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0));

/** True for an address the app may load or open: http or https, no spaces. */
export function isWebUrl(value: unknown): value is string {
  return typeof value === 'string' && /^https?:\/\/[^\s]+$/i.test(value.trim());
}

/** An http(s) address, or null. */
const webUrl = lenient((value): string | null => (isWebUrl(value) ? value.trim() : null));

/** A YouTube video id is exactly 11 of these characters. Nothing else is turned into a video address. */
export const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

const stringList = lenient((value): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '') : [],
);

const lowerText = (fallback: string) =>
  lenient((value): string => (typeof value === 'string' && value.trim() !== '' ? value.trim().toLowerCase() : fallback));

/** The staff post's id: a whole number of at least 1, or null. */
const postId = lenient((value): number | null => {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof number === 'number' && Number.isInteger(number) && number >= 1 ? number : null;
});

const rating = lenient((value): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null));

/** A list whose rows are parsed one by one: a row that does not fit is dropped, the others stay. */
function lenientList<S extends z.ZodType>(row: S) {
  return z.array(z.unknown()).transform((rows) =>
    rows.flatMap((candidate) => {
      const parsed = row.safeParse(candidate);
      return parsed.success ? [parsed.data as z.output<S>] : [];
    }),
  );
}

// ---------------------------------------------------------------------------------------------------------
// The details of a card (X-BE-02)
// ---------------------------------------------------------------------------------------------------------

// The shapes themselves live in types.ts (FeedItem carries them); they are re-exported here so an import from the schemas
// file keeps working.
export type { FeedDetails, FeedLeaderboardEntry, FeedMentionsDetails, FeedPerson, FeedPlanDetails } from './types';

/** An entry as `parseFeedItem` gives it: the plan's entry plus its details when the server sent usable ones. */
export type FeedItemWithDetails = FeedItem;

/** True for the leaderboard shape (`ta_mentions`). */
export function isMentionsDetails(details: FeedDetails | null | undefined): details is FeedMentionsDetails {
  return typeof details === 'object' && details !== null && 'leaderboard' in details;
}

/** True for the trip, event and activity shape. */
export function isPlanDetails(details: FeedDetails | null | undefined): details is FeedPlanDetails {
  return typeof details === 'object' && details !== null && 'participants' in details;
}

/** A whole number of at least 0, or null. */
const countOrNull = lenient((value): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : null,
);

/** An ISO 8601 moment ("2026-12-03T08:30:00+05:00"), or null: a card never feeds a guess to a date parser. */
const isoMoment = lenient((value): string | null =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value.trim()) ? value.trim() : null,
);

/** "HH:MM", or null. */
const clockTime = lenient((value): string | null => (typeof value === 'string' && /^\d{2}:\d{2}$/.test(value.trim()) ? value.trim() : null));

/** The id of a trip, event or activity as text (the server sends text; a number is kept as text). */
const referenceId = lenient((value): string | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
});

const leaderboardRowSchema = z.object({
  name: plainText,
  department: nullableText,
  count,
  staff_id: nullableText,
  avatar_url: webUrl,
});

const personSchema = z.object({ name: plainText, department: nullableText, avatar_url: webUrl });

const planSchema = z.object({
  reference_id: referenceId,
  name: nullableText,
  starts_at: isoMoment,
  starts_time: clockTime,
  starts_label: nullableText,
  ends_at: isoMoment,
  ends_time: clockTime,
  ends_label: nullableText,
  time_label: nullableText,
  all_day: flag,
  location: nullableText,
  department: nullableText,
  capacity: countOrNull,
  joined: countOrNull,
  seats_left: countOrNull,
  participants: lenient((value): FeedPerson[] =>
    Array.isArray(value)
      ? value.flatMap((row) => {
          const parsed = personSchema.safeParse(row);
          return parsed.success && parsed.data.name !== '' ? [parsed.data] : [];
        })
      : [],
  ),
});

/** A whole number from the server, or null. */
function wholeOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : null;
}

/** The leaderboard of a guest-mentions card; null without a single named row (the website then shows the text). */
function readMentions(raw: Record<string, unknown>): FeedMentionsDetails | null {
  if (!Array.isArray(raw.leaderboard)) return null;

  const rows: FeedLeaderboardEntry[] = [];
  for (const candidate of raw.leaderboard) {
    const parsed = leaderboardRowSchema.safeParse(candidate);
    if (!parsed.success || parsed.data.name === '') continue;
    // The place is the row's place in the list the server sent, the way the website numbers it.
    rows.push({ rank: rows.length + 1, ...parsed.data });
  }
  if (rows.length === 0) return null;

  const period = typeof raw.period_label === 'string' && raw.period_label.trim() !== '' ? raw.period_label : null;

  return {
    period_label: period,
    total: wholeOrNull(raw.total) ?? rows.reduce((sum, row) => sum + row.count, 0),
    employees: wholeOrNull(raw.employees) ?? rows.length,
    leaderboard: rows,
  };
}

/** The card of a trip, event or activity; null when it has nothing to draw. */
function readPlan(raw: Record<string, unknown>): FeedPlanDetails | null {
  const parsed = planSchema.safeParse(raw);
  if (!parsed.success) return null;

  const plan = parsed.data;
  const hasFacts = [plan.name, plan.starts_label, plan.ends_label, plan.time_label, plan.location].some((fact) => fact !== null);
  return hasFacts ? plan : null;
}

/** The details that fit the entry's type, or null (a post, a review and a type the app does not know have none). */
function readDetails(type: string, raw: unknown): FeedDetails | null {
  if (!isRecord(raw)) return null;
  if (type === 'ta_mentions') return readMentions(raw);
  if (type === 'trip' || type === 'event' || type === 'activity') return readPlan(raw);
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// The parts of an entry
// ---------------------------------------------------------------------------------------------------------

const EMPTY_AUTHOR: FeedAuthor = { name: '', avatar_url: null, staff_id: null };

const authorSchema = z
  .object({ name: plainText, avatar_url: webUrl, staff_id: nullableText })
  .catch(EMPTY_AUTHOR);

export const EMPTY_MEDIA: FeedMedia = { type: null, url: null, images: [] };

/**
 * `image` keeps every picture that is an address (the first one when the list is empty); `youtube` keeps the video id only
 * when it has the shape of one. Anything else is no media.
 */
const mediaSchema = z
  .object({ type: z.unknown().optional(), url: z.unknown().optional(), images: z.unknown().optional() })
  .catch({ type: null, url: null, images: [] })
  .transform((raw): FeedMedia => {
    if (raw.type === 'youtube') {
      return typeof raw.url === 'string' && YOUTUBE_ID.test(raw.url) ? { type: 'youtube', url: raw.url, images: [] } : EMPTY_MEDIA;
    }
    if (raw.type === 'image') {
      const listed = Array.isArray(raw.images) ? raw.images.filter(isWebUrl).map((url) => url.trim()) : [];
      const first = isWebUrl(raw.url) ? raw.url.trim() : null;
      const images = listed.length > 0 ? listed : first !== null ? [first] : [];
      return images.length > 0 ? { type: 'image', url: first ?? images[0], images } : EMPTY_MEDIA;
    }
    return EMPTY_MEDIA;
  });

const EMPTY_REACTIONS: FeedReactions = { enabled: false, count: 0, reacted: false };

const reactionsSchema = z
  .object({ enabled: flag, count, reacted: flag })
  .catch(EMPTY_REACTIONS);

const joinSchema = z
  .object({ joinable: flag, joined: flag, full: flag, current: count, max: count, participants: stringList })
  .nullable()
  .catch(null)
  .transform((join): FeedJoin | null => join);

const linkSchema = z
  .object({ module: nullableText, route: nullableText })
  .nullable()
  .catch(null)
  .transform((link): FeedLink | null => (link && link.module !== null && link.route !== null ? { module: link.module, route: link.route } : null));

const NO_RIGHTS: FeedCan = { edit: false, delete: false };

const canSchema = z.object({ edit: flag, delete: flag }).catch(NO_RIGHTS);

// ---------------------------------------------------------------------------------------------------------
// One entry
// ---------------------------------------------------------------------------------------------------------

/**
 * One entry of the unified feed or one staff post. `source` and `type` are kept in lower case (`staff` and `post` when the
 * server sent none, as its own mapper does); the card is chosen from them by `cardKindOf`.
 */
export const feedItemSchema: z.ZodType<Omit<FeedItem, 'details'> & { details?: unknown }> = z.object({
  key: z.string().trim().min(1),
  source: lowerText('staff'),
  type: lowerText('post'),
  post_id: postId,
  title: nullableText,
  text: nullableText,
  author: authorSchema,
  published_at: nullableText,
  language: nullableText,
  is_pinned: flag,
  media: mediaSchema,
  rating,
  rating_image_url: webUrl,
  reactions: reactionsSchema,
  join: joinSchema,
  link: linkSchema,
  can: canSchema,
  details: z.unknown().optional(),
});

/**
 * `feedItemSchema` stays a plain object schema (its `.shape` lists the keys the server sends, which the contract run compares);
 * this reader adds the type-dependent reading of `details`. No usable details: no `details` key at all, so the card draws its
 * text and the entry looks as it always did.
 */
const feedItemReader: z.ZodType<FeedItemWithDetails> = feedItemSchema.transform(({ details, ...item }): FeedItemWithDetails => {
  const read = readDetails(item.type, details);
  return read === null ? item : { ...item, details: read };
});

/** One entry, or null when it is not one (no key, not an object). */
export function parseFeedItem(raw: unknown): FeedItemWithDetails | null {
  const parsed = feedItemReader.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** The rows of a feed page. A row that is not an entry is left out; an answer that is not a list is an error. */
export function parseFeedItems(raw: unknown): FeedItemWithDetails[] {
  if (!Array.isArray(raw)) throw new TypeError('The feed answer is not a list');
  return lenientList(feedItemReader).parse(raw);
}

// ---------------------------------------------------------------------------------------------------------
// The Instagram strip and the heart counts
// ---------------------------------------------------------------------------------------------------------

const instagramTileSchema: z.ZodType<InstagramTile> = z.object({
  id: z.number().int().min(0),
  permalink: webUrl,
  image_url: webUrl,
  caption: nullableText,
  posted_at: nullableText,
});

/** The tiles of the strip. A row without a numeric id is left out. */
export function parseInstagramTiles(raw: unknown): InstagramTile[] {
  if (!Array.isArray(raw)) throw new TypeError('The Instagram answer is not a list');
  return lenientList(instagramTileSchema).parse(raw);
}

/** The key of an item the website lets a person heart: the same shape the server accepts. */
const ITEM_KEY = /^[a-z]+_[A-Za-z0-9_-]{1,90}$/;

const reactionSchema = z.object({ count, reacted: flag });

/** `GET /feed/reactions`: `{"post_12": {"count": 3, "reacted": false}}`. An entry that does not fit is left out. */
export function parseReactionMap(raw: unknown): ReactionMap {
  if (!isRecord(raw)) throw new TypeError('The reactions answer is not an object');
  const map: ReactionMap = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!ITEM_KEY.test(key)) continue;
    const parsed = reactionSchema.safeParse(value);
    if (parsed.success) map[key] = { count: parsed.data.count, reacted: parsed.data.reacted };
  }
  return map;
}

/** The answer of `PUT /feed/items/{key}/reaction`: `{count, reacted}`, or null when it is not that. */
export function parseReactionAnswer(raw: unknown): { count: number; reacted: boolean } | null {
  if (!isRecord(raw) || typeof raw.count !== 'number' || typeof raw.reacted !== 'boolean') return null;
  const parsed = reactionSchema.safeParse(raw);
  return parsed.success ? { count: parsed.data.count, reacted: parsed.data.reacted } : null;
}
