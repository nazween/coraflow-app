import { useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useCallback } from 'react';

import { isApiError, type ApiError } from '@/lib/api';
import { useApiQuery, type ApiPage, type CursorPageMeta } from '@/lib/query';
import { errorSentence, type ErrorLike } from '@/ui';

import { getFeedSettings, getGoogleReviews, getInstagramStats } from './api';
import { blockKey, googleReviewsKey, instagramStatsKey } from './keys';
import type { FeedSettings, GoogleReviewsBlock, InstagramStats } from './schemas';

/**
 * The whole settings block. It holds booleans and plain values, never a key, but it also carries the Instagram and
 * Google Reviews state, so it is kept in memory only (meta.persist false) like the two queries below: nothing of this
 * module is written to the phone's disk, and an Admin always sees the server's answer after a cold start.
 */
export function useFeedSettings(): UseQueryResult<FeedSettings, ApiError> {
  return useApiQuery<FeedSettings, CursorPageMeta, FeedSettings, ApiError>(
    blockKey(),
    ({ signal }) => getFeedSettings(signal),
    { persist: false, select: (page) => page.data },
  );
}

/** The Instagram numbers. Never written to disk (meta.persist false). */
export function useInstagramStats(): UseQueryResult<InstagramStats, ApiError> {
  return useApiQuery<InstagramStats, CursorPageMeta, InstagramStats, ApiError>(
    instagramStatsKey(),
    ({ signal }) => getInstagramStats(signal),
    { persist: false, select: (page) => page.data },
  );
}

/** The Google Reviews scraper's switch and token state. Never written to disk (meta.persist false). */
export function useGoogleReviews(): UseQueryResult<GoogleReviewsBlock, ApiError> {
  return useApiQuery<GoogleReviewsBlock, CursorPageMeta, GoogleReviewsBlock, ApiError>(
    googleReviewsKey(),
    ({ signal }) => getGoogleReviews(signal),
    { persist: false, select: (page) => page.data },
  );
}

/** The settings the screens hold right now, or undefined before the first load. */
export function readSettings(client: QueryClient): FeedSettings | undefined {
  return client.getQueryData<ApiPage<FeedSettings>>(blockKey())?.data;
}

/** Puts a saved block into the cached settings, so every row shows the answer of the server without another request. */
export function patchSettings(client: QueryClient, update: (settings: FeedSettings) => FeedSettings): void {
  client.setQueryData<ApiPage<FeedSettings>>(blockKey(), (old) => (old ? { ...old, data: update(old.data) } : old));
}

export function patchGoogleReviews(client: QueryClient, update: (block: GoogleReviewsBlock) => GoogleReviewsBlock): void {
  client.setQueryData<ApiPage<GoogleReviewsBlock>>(googleReviewsKey(), (old) => (old ? { ...old, data: update(old.data) } : old));
}

/**
 * The part of the settings a save belongs to. Saves of one part run one after another, on every screen: the three scraped
 * review switches live on the overview (Agoda, HolidayCheck) and on the Booking.com screen, and both send all three.
 */
export type SavePart =
  | 'external'
  | 'interval'
  | 'cards'
  | 'reactions'
  | 'google_reviews'
  | `source:${string}`;

/**
 * The tail of each part's queue. It lives outside the components, so a save on one screen waits for a save of the same
 * part on another screen; it is kept per query client, so each signed-in app (and each test) has its own queues.
 */
const queueTails = new WeakMap<QueryClient, Map<SavePart, Promise<unknown>>>();

/** Adds a job to the end of the queue of one part. A job that fails does not stop the ones behind it. */
export function enqueueSave<T>(client: QueryClient, part: SavePart, job: () => Promise<T>): Promise<T> {
  let tails = queueTails.get(client);
  if (!tails) {
    tails = new Map();
    queueTails.set(client, tails);
  }
  const run = (tails.get(part) ?? Promise.resolve()).then(job);
  tails.set(part, run.catch(() => undefined));
  return run;
}

/**
 * Runs the saves of one part one after another. A save that replaces a set of switches (the seven reactions, the three
 * scraped review switches) builds its body from the newest cached block, so two quick flips must not overlap: the second
 * waits for the first and then reads the first one's result, even when the two flips were made on different screens.
 */
export function useSaveQueue(part: SavePart): <T>(job: () => Promise<T>) => Promise<T> {
  const client = useQueryClient();
  return useCallback(<T,>(job: () => Promise<T>): Promise<T> => enqueueSave(client, part, job), [client, part]);
}

export function useSettingsClient(): QueryClient {
  return useQueryClient();
}

/** The sentence under "Test connection" and under a refused save when the server answered 429. */
export const TRY_AGAIN_IN_A_MINUTE = 'Try again in a minute';

/** The toast of a switch that did not save (the mockup's words). */
export const SWITCH_NOT_SAVED = "Couldn't save. Check your connection.";

export function isRateLimited(error: unknown): boolean {
  return isApiError(error) && error.status === 429;
}

/** One sentence for a failed save: the rate limit in its own words, the mockup's sentence for a switch otherwise. */
export function switchFailureMessage(error: unknown): string {
  return isRateLimited(error) ? `${TRY_AGAIN_IN_A_MINUTE}.` : SWITCH_NOT_SAVED;
}

/** One sentence for a failed form save or test: the rate limit, else the server's own words. */
export function failureSentence(error: unknown): string {
  if (isRateLimited(error)) return `${TRY_AGAIN_IN_A_MINUTE}.`;
  return errorSentence((error ?? null) as ErrorLike | null);
}
