/**
 * The calls of the sign-in and security screen (wave A plan 3.4, "Security endpoints"). Every path is under `/me`. Answers are
 * parsed with the schemas of `schemas.ts` and mapped here, so the screen only ever sees the shapes below.
 *
 *   GET    /me/security                  the PIN state, the passkeys, the Google and Apple connections, the recent-sign-in flag
 *   PUT    /me/pin                       {pin, pin_confirmation, device_secret?} -> {pin: "active", device_secret}
 *   DELETE /me/pin                       204; the server also forgets every trusted phone, so the app deletes its secret
 *   POST   /me/passkeys/options          -> {challenge_id, options}
 *   POST   /me/passkeys                  {challenge_id, response} -> 201 the new passkey
 *   DELETE /me/passkeys/{id}             204
 *   POST   /me/social/apple              {identity_token, nonce}
 *   POST   /me/social/google/connect     -> {url, expires_in}: the page that starts the browser round trip
 *   DELETE /me/social/{google|apple}     204
 *
 * Every write is sensitive. Within 15 minutes of a full sign-in the server asks for nothing; otherwise it answers 403 with the
 * reason `recent_auth_required` and wants the same call again with `current_password` in the body (also for DELETE). So every
 * write here takes the password as its last, optional argument and puts it in the body as `current_password`: `withRecentAuth`
 * calls it without one first, and with the typed one when the server asks. The retry gets a new Idempotency-Key (the client makes
 * one for every call): the first answer was a final 403, and the same key would replay it.
 *
 * None of these is queued in the outbox: each one needs the server's answer (a secret, a refusal, a challenge), so the screen
 * checks the connection first (`requireOnline`).
 */
import * as Passkeys from 'react-native-passkeys';

import { api } from '@/lib/api';
import { PASSKEY_RP_ID } from '@/features/signin/methods/passkey';

import {
  googleConnectSchema,
  passkeyItemSchema,
  passkeyOptionsSchema,
  pinAnswerSchema,
  securitySchema,
  type PinStateName,
} from './schemas';

// ---------------------------------------------------------------------------------------------------------
// What the screen reads
// ---------------------------------------------------------------------------------------------------------

export interface PasskeyItem {
  id: string;
  /** What the person's phone called itself when it added the passkey ("iPhone"). Never empty. */
  label: string;
  /** ISO 8601 with the offset, or null. */
  createdAt: string | null;
  lastUsedAt: string | null;
}

export interface SecurityState {
  pin: { state: PinStateName; setAt: string | null };
  passkeys: { available: boolean; items: PasskeyItem[] };
  google: { available: boolean; connected: boolean; email: string | null; connectInApp: boolean };
  apple: { available: boolean; connected: boolean; email: string | null };
  recentAuth: { fresh: boolean; hadFullSignin: boolean };
}

export type SocialProvider = 'google' | 'apple';

export const PASSKEY_FALLBACK_LABEL = 'Passkey';

export function toPasskeyItem(raw: unknown): PasskeyItem | null {
  const parsed = passkeyItemSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { id, label, created_at, last_used_at } = parsed.data;
  return { id, label: label.trim() === '' ? PASSKEY_FALLBACK_LABEL : label.trim(), createdAt: created_at, lastUsedAt: last_used_at };
}

/** Parses the answer of `GET /me/security`. Throws only when the body is not an object. */
export function mapSecurity(raw: unknown): SecurityState {
  const answer = securitySchema.parse(raw);
  const items = answer.passkeys.items.flatMap((row) => {
    const item = toPasskeyItem(row);
    return item === null ? [] : [item];
  });
  return {
    pin: { state: answer.pin.state, setAt: answer.pin.set_at },
    passkeys: { available: answer.passkeys.available, items },
    google: {
      available: answer.google.available,
      connected: answer.google.connected,
      email: answer.google.email,
      connectInApp: answer.google.connect_in_app,
    },
    apple: { available: answer.apple.available, connected: answer.apple.connected, email: answer.apple.email },
    recentAuth: { fresh: answer.recent_auth.fresh, hadFullSignin: answer.recent_auth.had_full_signin },
  };
}

export async function getSecurity(signal?: AbortSignal): Promise<{ data: SecurityState }> {
  const { data } = await api.get<unknown>('/me/security', { signal });
  return { data: mapSecurity(data) };
}

// ---------------------------------------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------------------------------------

/** The body of a write, with the password added only when the server asked for it. */
function body(fields: Record<string, unknown>, currentPassword?: string): Record<string, unknown> {
  return currentPassword === undefined ? fields : { ...fields, current_password: currentPassword };
}

/** A well-formed device secret: 64 lowercase hex characters (the server refuses anything else with a 422). */
export function isDeviceSecret(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

export interface SetPinInput {
  pin: string;
  pinConfirmation: string;
  /** The secret this phone already holds for the person, so that the server replaces its trust row instead of adding one. */
  deviceSecret?: string | null;
}

export interface SetPinResult {
  /** The new secret for this phone, or null (a shared phone, or an answer the server did not keep). */
  deviceSecret: string | null;
}

export async function setPin(input: SetPinInput, currentPassword?: string): Promise<SetPinResult> {
  const fields: Record<string, unknown> = { pin: input.pin, pin_confirmation: input.pinConfirmation };
  if (isDeviceSecret(input.deviceSecret)) fields.device_secret = input.deviceSecret;
  const { data } = await api.put<unknown>('/me/pin', body(fields, currentPassword));
  return { deviceSecret: pinAnswerSchema.parse(data)?.device_secret ?? null };
}

export async function removePin(currentPassword?: string): Promise<void> {
  await api.delete('/me/pin', currentPassword === undefined ? {} : { body: body({}, currentPassword) });
}

// --- Passkeys ----------------------------------------------------------------------------------------------

export type PasskeyCreateRequest = Parameters<typeof Passkeys.create>[0];

export interface PasskeyChallenge {
  challengeId: string;
  request: PasskeyCreateRequest;
}

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null);
const nonEmptyText = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** The answer of the options call could not be used: not a challenge, or options that `Passkeys.create` cannot take. */
export class PasskeyAnswerError extends Error {
  constructor(message = 'The passkey answer could not be read.') {
    super(message);
    this.name = 'PasskeyAnswerError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Reads `{challenge_id, options}`. The options are in the JSON form `react-native-passkeys` takes (binary values in base64url), as
 * the sign-in does with `Passkeys.get`: `options.publicKey` when the portal wraps them like the browser's own call does, or the
 * options themselves. They must name a challenge, the relying party and the person; the relying party's id falls back to the
 * portal's host, which the app's associated domain covers.
 */
export function readPasskeyOptions(data: unknown): PasskeyChallenge {
  const parsed = passkeyOptionsSchema.safeParse(data);
  if (!parsed.success) throw new PasskeyAnswerError();
  const wrapped = record(parsed.data.options.publicKey);
  const options = wrapped ?? parsed.data.options;
  const rp = record(options.rp);
  if (!nonEmptyText(options.challenge) || !rp || !record(options.user)) throw new PasskeyAnswerError();
  const rpId = nonEmptyText(rp.id) ? rp.id : PASSKEY_RP_ID;
  return {
    challengeId: parsed.data.challenge_id,
    request: { ...options, rp: { ...rp, id: rpId } } as unknown as PasskeyCreateRequest,
  };
}

export async function getPasskeyChallenge(currentPassword?: string): Promise<PasskeyChallenge> {
  const { data } = await api.post<unknown>('/me/passkeys/options', body({}, currentPassword));
  return readPasskeyOptions(data);
}

/** The only credential type WebAuthn has, and the value the portal requires in `response.type`. */
const PUBLIC_KEY = 'public-key';

/**
 * What the phone's own sheet gave back must hold what the portal reads (the id, the client data and the attestation object);
 * otherwise it is not worth a request. It goes back unchanged, only a missing `type` is filled in (the library always sends it).
 */
export function readAttestation(credential: unknown): Json {
  const answer = record(credential);
  const inner = record(answer?.response);
  if (
    !answer ||
    !inner ||
    !nonEmptyText(answer.id) ||
    !nonEmptyText(inner.clientDataJSON) ||
    !nonEmptyText(inner.attestationObject) ||
    (answer.type !== undefined && answer.type !== PUBLIC_KEY)
  ) {
    throw new PasskeyAnswerError('The phone gave an answer that could not be used.');
  }
  return answer.type === undefined ? { ...answer, type: PUBLIC_KEY } : answer;
}

export async function addPasskey(
  input: { challengeId: string; response: Json },
  currentPassword?: string,
): Promise<PasskeyItem | null> {
  const { data } = await api.post<unknown>('/me/passkeys', body({ challenge_id: input.challengeId, response: input.response }, currentPassword));
  return toPasskeyItem(data);
}

export async function removePasskey(id: string, currentPassword?: string): Promise<void> {
  await api.delete(`/me/passkeys/${encodeURIComponent(id)}`, currentPassword === undefined ? {} : { body: body({}, currentPassword) });
}

// --- Google and Apple --------------------------------------------------------------------------------------

export async function connectApple(input: { identityToken: string; nonce: string }, currentPassword?: string): Promise<void> {
  await api.post('/me/social/apple', body({ identity_token: input.identityToken, nonce: input.nonce }, currentPassword));
}

export interface GoogleConnectStart {
  url: string;
  expiresIn: number;
}

export async function startGoogleConnect(currentPassword?: string): Promise<GoogleConnectStart> {
  const { data } = await api.post<unknown>('/me/social/google/connect', body({}, currentPassword));
  const answer = googleConnectSchema.parse(data);
  return { url: answer.url, expiresIn: answer.expires_in };
}

export async function disconnectSocial(provider: SocialProvider, currentPassword?: string): Promise<void> {
  await api.delete(`/me/social/${provider}`, currentPassword === undefined ? {} : { body: body({}, currentPassword) });
}
