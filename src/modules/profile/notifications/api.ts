/**
 * The calls of "Notifications & sounds" (portal task Y-BE-01). Every path is under `/me`. Answers are parsed with the schemas of
 * `schemas.ts`, so the screen only ever sees the shapes below.
 *
 *   GET  /me/push-preferences   the sound choice and the groups
 *   PUT  /me/push-preferences   {sound?, muted?}: the same answer back; 422 names `muted.<i>` for an unknown or locked key
 *   POST /me/push-test          one test push to the person's own phones: 202 {devices: n}, 200 {devices: 0}, 429 beyond 3 a minute
 *
 * Both writes carry a new Idempotency-Key (the client makes it). Neither is queued in the outbox: a setting that is saved "later"
 * would arrive after the person has changed their mind, and a test push that is replayed an hour later is a surprise.
 *
 * After every answer about the sound the app keeps a copy on the phone (`rememberPushSound`), which the foreground handler reads.
 */
import { api, isApiError } from '@/lib/api';
import { rememberPushSound } from '@/lib/push';

import { parsePushPreferences, pushTestAnswerSchema, type PushPreferences, type PushPreferencesChange } from './schemas';

async function readAnswer(raw: unknown): Promise<PushPreferences> {
  const preferences = parsePushPreferences(raw);
  // The copy for the foreground handler. It never throws, so a full disk cannot turn a good answer into an error.
  await rememberPushSound(preferences.sound);
  return preferences;
}

export async function getPushPreferences(signal?: AbortSignal): Promise<{ data: PushPreferences }> {
  const { data } = await api.get<unknown>('/me/push-preferences', { signal });
  return { data: await readAnswer(data) };
}

/** Saves what changed and answers what the server now holds. Throws an `ApiError` when the server refuses or cannot be reached. */
export async function savePushPreferences(change: PushPreferencesChange): Promise<PushPreferences> {
  const body: Record<string, unknown> = {};
  if (change.sound !== undefined) body.sound = change.sound;
  if (change.muted !== undefined) body.muted = change.muted;
  const { data } = await api.put<unknown>('/me/push-preferences', body);
  return readAnswer(data);
}

/** What the test push came to. */
export type TestPushOutcome =
  | { kind: 'sent'; devices: number }
  /** The account has no active phone to send to. */
  | { kind: 'none' }
  /** More than three a minute. */
  | { kind: 'throttled'; retryAfter: number | null }
  /** Anything else: no connection, a server error. */
  | { kind: 'failed' };

/** Sends the test push. Never throws: every way it can end is an outcome the screen words. */
export async function sendTestPush(): Promise<TestPushOutcome> {
  try {
    const { data } = await api.post<unknown>('/me/push-test', {});
    const { devices } = pushTestAnswerSchema.parse(data);
    return devices > 0 ? { kind: 'sent', devices } : { kind: 'none' };
  } catch (error) {
    if (isApiError(error) && error.status === 429) return { kind: 'throttled', retryAfter: error.retryAfter };
    return { kind: 'failed' };
  }
}
