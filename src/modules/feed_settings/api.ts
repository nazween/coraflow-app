/**
 * The calls of the feed settings module (wave-D.md section 5.6). Paths are below /api/v1.
 *
 * Rules kept here:
 *  - Every answer is read through a zod schema (schemas.ts), so a screen never sees a shape the server did not promise.
 *  - Nothing in this file logs, and no request body is kept anywhere: a body can hold a key or a token.
 *  - A write goes straight to the API client (an admin write needs a connection; there is no outbox kind). The client
 *    gives every write its own Idempotency-Key, so a repeated tap is a new request, never a replay.
 */
import { api } from '@/lib/api';

import {
  cardsBlockSchema,
  externalBlockSchema,
  feedSettingsSchema,
  generalBlockSchema,
  googleReviewsBlockSchema,
  instagramBlockSchema,
  instagramBody,
  instagramStatsSchema,
  reactionsBlockSchema,
  syncIntervalBody,
  testResultSchema,
  tokenAnswerSchema,
  googleReviewsBody,
  type CardsBlock,
  type ExternalBlock,
  type FeedSettings,
  type GeneralBlock,
  type GoogleReviewsBlock,
  type InstagramBlock,
  type InstagramStats,
  type ReactionsBlock,
  type TestResult,
} from './schemas';
import { sourcePath, type SourceSlug, type TestService } from './sources';

const BASE = '/admin/feed-settings';

/** GET /admin/feed-settings (FSET-01): the whole block. */
export async function getFeedSettings(signal?: AbortSignal): Promise<{ data: FeedSettings }> {
  const { data } = await api.get<unknown>(BASE, { signal });
  return { data: feedSettingsSchema.parse(data) };
}

/** PUT /admin/feed-settings (FSET-10): the sync interval in minutes. Answers the `general` block. */
export async function putSyncInterval(minutes: number): Promise<GeneralBlock> {
  const { data } = await api.put<unknown>(BASE, syncIntervalBody(minutes));
  return generalBlockSchema.parse(data);
}

/** PUT /admin/feed-settings/<source> (FSET-02 to FSET-05, FSET-07). Answers the raw block; `applySourceAnswer` reads it. */
export async function putSource(slug: SourceSlug, body: Record<string, unknown>): Promise<unknown> {
  const { data } = await api.put<unknown>(sourcePath(slug), body);
  return data;
}

/** PUT .../external-reviews (FSET-06): all three switches. */
export async function putExternalReviews(body: ExternalBlock): Promise<ExternalBlock> {
  const { data } = await api.put<unknown>(`${BASE}/external-reviews`, body);
  return externalBlockSchema.parse(data);
}

/** PUT .../cards (FSET-08): both switches. */
export async function putCards(body: CardsBlock): Promise<CardsBlock> {
  const { data } = await api.put<unknown>(`${BASE}/cards`, body);
  return cardsBlockSchema.parse(data);
}

/** PUT .../reactions (FSET-09): all seven switches. */
export async function putReactions(body: ReactionsBlock): Promise<ReactionsBlock> {
  const { data } = await api.put<unknown>(`${BASE}/reactions`, body);
  return reactionsBlockSchema.parse(data);
}

export interface InstagramSaved {
  instagram: InstagramBlock;
  /** The server's sentence about the account it verified, when it sent one. */
  message: string | null;
}

/**
 * PUT .../instagram (FSET-11): saves a new token after the server has checked it with Instagram. A refused token is a
 * 422 with `fields.access_token`; the caller shows that message under the field. The token is never answered.
 */
export async function putInstagramToken(token: string): Promise<InstagramSaved> {
  const { data, meta } = await api.put<unknown>(`${BASE}/instagram`, instagramBody(token));
  const message = typeof meta.message === 'string' && meta.message.trim() !== '' ? meta.message.trim() : null;
  return { instagram: instagramBlockSchema.parse(data), message };
}

/** GET .../instagram/stats (FSET-11). */
export async function getInstagramStats(signal?: AbortSignal): Promise<{ data: InstagramStats }> {
  const { data } = await api.get<unknown>(`${BASE}/instagram/stats`, { signal });
  return { data: instagramStatsSchema.parse(data) };
}

/** GET .../google-reviews (FSET-12). */
export async function getGoogleReviews(signal?: AbortSignal): Promise<{ data: GoogleReviewsBlock }> {
  const { data } = await api.get<unknown>(`${BASE}/google-reviews`, { signal });
  return { data: googleReviewsBlockSchema.parse(data) };
}

/** PUT .../google-reviews (FSET-12): the scraper's import on or off. */
export async function putGoogleReviews(enabled: boolean): Promise<GoogleReviewsBlock> {
  const { data } = await api.put<unknown>(`${BASE}/google-reviews`, googleReviewsBody(enabled));
  return googleReviewsBlockSchema.parse(data);
}

/**
 * POST .../google-reviews/token (FSET-12): makes a new import token and answers it once. The old one stops working at
 * once. Answers null when the server sent no token (an idempotent replay answers `data: null`, and the server never
 * repeats a token): the screen then says so and the person makes a new one. The token is returned to the caller and
 * nowhere else: it is not cached, not stored and not logged.
 */
export async function createImportToken(): Promise<string | null> {
  const { data } = await api.post<unknown>(`${BASE}/google-reviews/token`);
  const parsed = tokenAnswerSchema.safeParse(data);
  return parsed.success ? parsed.data.token : null;
}

const TEST_PATHS: Record<TestService, string> = {
  tripadvisor: `${BASE}/tripadvisor/test`,
  'google-places': `${BASE}/google-places/test`,
  imgbb: `${BASE}/imgbb/test`,
  instagram: `${BASE}/instagram/test`,
};

/** POST .../<service>/test: one real request with the key that is stored. A refused key is `ok: false`, not an error. */
export async function testConnection(service: TestService): Promise<TestResult> {
  const { data } = await api.post<unknown>(TEST_PATHS[service]);
  return testResultSchema.parse(data);
}
