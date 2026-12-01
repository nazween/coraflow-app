/**
 * The shapes of the feed settings answers (wave-D.md section 5.6) and the bodies the app sends back.
 *
 * Two rules from decision D12 shape this file:
 *  - No answer holds a key, token or password. The server sends `key_configured`, `configured` and `token_configured`
 *    booleans, and the schemas below have no field that could carry a secret (except `tokenAnswerSchema`, the import
 *    token that is answered once).
 *  - A save that replaces a set of switches sends every switch of the set. A partial body is a 422 on the server, and
 *    the builders here cannot make one: they take the whole block and the one change.
 */
import { z } from 'zod';

/** The shortest sync interval in minutes, and the longest the server takes (one week). */
export const MIN_SYNC_INTERVAL = 5;
export const MAX_SYNC_INTERVAL = 10080;

// ---------------------------------------------------------------------------------------------------------
// What the server answers
// ---------------------------------------------------------------------------------------------------------

/** A date as ISO 8601 text, or nothing. */
const isoOrNull = z.string().nullish().transform((value) => value ?? null);

const textOrNull = z.string().nullish().transform((value) => value ?? null);

const numberOrNull = z.number().nullish().transform((value) => value ?? null);

export const tripadvisorBlockSchema = z.object({
  enabled: z.boolean(),
  key_configured: z.boolean(),
  location_id: z
    .union([z.number(), z.string()])
    .nullish()
    .transform((value) => (value === undefined || value === null ? null : String(value))),
  language: textOrNull,
  base_url: textOrNull,
  maldives_ranking: numberOrNull,
  maldives_total: numberOrNull,
});

export const plyxBlockSchema = z.object({ enabled: z.boolean(), key_configured: z.boolean() });

export const bookingBlockSchema = z.object({
  enabled: z.boolean(),
  key_configured: z.boolean(),
  hotel_id: textOrNull,
});

export const googlePlacesBlockSchema = z.object({
  enabled: z.boolean(),
  key_configured: z.boolean(),
  place_id: textOrNull,
});

export const externalBlockSchema = z.object({
  booking_enabled: z.boolean(),
  agoda_enabled: z.boolean(),
  holidaycheck_enabled: z.boolean(),
});

export const imgbbBlockSchema = z.object({ key_configured: z.boolean() });

export const cardsBlockSchema = z.object({
  activity_in_feed: z.boolean(),
  activity_in_quick_actions: z.boolean(),
});

export const reactionsBlockSchema = z.object({
  enabled: z.boolean(),
  posts_enabled: z.boolean(),
  reviews_enabled: z.boolean(),
  trips_enabled: z.boolean(),
  events_enabled: z.boolean(),
  activities_enabled: z.boolean(),
  instagram_enabled: z.boolean(),
});

export const generalBlockSchema = z.object({
  sync_interval: z.number(),
  enabled_sources: z
    .array(z.string())
    .nullish()
    .transform((value) => value ?? []),
});

export const instagramBlockSchema = z.object({
  configured: z.boolean(),
  token_expires_at: isoOrNull,
  token_updated_at: isoOrNull,
  last_sync_at: isoOrNull,
  last_sync_summary: textOrNull,
});

export const googleReviewsBlockSchema = z.object({
  enabled: z.boolean(),
  token_configured: z.boolean(),
});

/** GET /admin/feed-settings: the whole block (FSET-01). */
export const feedSettingsSchema = z.object({
  sources: z.object({
    tripadvisor: tripadvisorBlockSchema,
    plyx: plyxBlockSchema,
    booking: bookingBlockSchema,
    google_places: googlePlacesBlockSchema,
    external: externalBlockSchema,
  }),
  imgbb: imgbbBlockSchema,
  cards: cardsBlockSchema,
  reactions: reactionsBlockSchema,
  general: generalBlockSchema,
  instagram: instagramBlockSchema,
  google_reviews: googleReviewsBlockSchema,
});

/** POST .../test: whether the stored key worked, and one sentence saying why not. */
export const testResultSchema = z.object({
  ok: z.boolean(),
  message: z
    .string()
    .nullish()
    .transform((value) => value ?? ''),
});

/** GET .../instagram/stats. */
export const instagramStatsSchema = z.object({
  total_posts: z.number(),
  last_scraped: isoOrNull,
});

/** POST .../google-reviews/token: the one secret the module ever receives. It is shown once and never kept. */
export const tokenAnswerSchema = z.object({ token: z.string().min(1) });

export type TripadvisorBlock = z.infer<typeof tripadvisorBlockSchema>;
export type PlyxBlock = z.infer<typeof plyxBlockSchema>;
export type BookingBlock = z.infer<typeof bookingBlockSchema>;
export type GooglePlacesBlock = z.infer<typeof googlePlacesBlockSchema>;
export type ExternalBlock = z.infer<typeof externalBlockSchema>;
export type ImgbbBlock = z.infer<typeof imgbbBlockSchema>;
export type CardsBlock = z.infer<typeof cardsBlockSchema>;
export type ReactionsBlock = z.infer<typeof reactionsBlockSchema>;
export type GeneralBlock = z.infer<typeof generalBlockSchema>;
export type InstagramBlock = z.infer<typeof instagramBlockSchema>;
export type GoogleReviewsBlock = z.infer<typeof googleReviewsBlockSchema>;
export type FeedSettings = z.infer<typeof feedSettingsSchema>;
export type TestResult = z.infer<typeof testResultSchema>;
export type InstagramStats = z.infer<typeof instagramStatsSchema>;

// ---------------------------------------------------------------------------------------------------------
// What the app sends
// ---------------------------------------------------------------------------------------------------------

/** The seven reaction switches, in the order the screen lists them: the master switch first. */
export const REACTION_KEYS = [
  'enabled',
  'posts_enabled',
  'reviews_enabled',
  'trips_enabled',
  'events_enabled',
  'activities_enabled',
  'instagram_enabled',
] as const;
export type ReactionKey = (typeof REACTION_KEYS)[number];

/** Every save of the reactions sends all seven booleans (FSET-09): the stored block with the one change applied. */
export function reactionsBody(current: ReactionsBlock, change: Partial<ReactionsBlock> = {}): ReactionsBlock {
  const next = { ...current, ...change };
  return {
    enabled: next.enabled,
    posts_enabled: next.posts_enabled,
    reviews_enabled: next.reviews_enabled,
    trips_enabled: next.trips_enabled,
    events_enabled: next.events_enabled,
    activities_enabled: next.activities_enabled,
    instagram_enabled: next.instagram_enabled,
  };
}

/** Both card switches, always (FSET-08). */
export function cardsBody(current: CardsBlock, change: Partial<CardsBlock> = {}): CardsBlock {
  const next = { ...current, ...change };
  return { activity_in_feed: next.activity_in_feed, activity_in_quick_actions: next.activity_in_quick_actions };
}

/** All three scraped-review switches, always (FSET-06). */
export function externalBody(current: ExternalBlock, change: Partial<ExternalBlock> = {}): ExternalBlock {
  const next = { ...current, ...change };
  return {
    booking_enabled: next.booking_enabled,
    agoda_enabled: next.agoda_enabled,
    holidaycheck_enabled: next.holidaycheck_enabled,
  };
}

/** A sync interval the server accepts: a whole number of minutes from 5 up to a week. */
export function clampSyncInterval(minutes: number): number {
  if (!Number.isFinite(minutes)) return MIN_SYNC_INTERVAL;
  return Math.min(MAX_SYNC_INTERVAL, Math.max(MIN_SYNC_INTERVAL, Math.round(minutes)));
}

export function syncIntervalBody(minutes: number): { sync_interval: number } {
  return { sync_interval: clampSyncInterval(minutes) };
}

/** The Instagram token as typed, without the blanks around it. The server also trims it. */
export function instagramBody(token: string): { access_token: string } {
  return { access_token: token.trim() };
}

/** What the Google Reviews switch sends. */
export function googleReviewsBody(enabled: boolean): { enabled: boolean } {
  return { enabled };
}
