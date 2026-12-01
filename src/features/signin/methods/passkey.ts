/**
 * Sign in with a passkey (parity AUTH-03).
 *
 *   POST /auth/passkey/options        -> {challenge_id, options: {publicKey: {...}}}
 *   Passkeys.get(options.publicKey)   the phone's own sheet (Face ID, Touch ID or the screen lock)
 *   POST /auth/passkey                {challenge_id, response, device, device_secret?} -> the login payload
 *
 * The wire format needs no conversion. The portal's PasskeyService returns the options with every binary value in
 * base64url and expects the answer in the shape of the browser's PublicKeyCredential.toJSON(), also base64url. That is
 * the JSON form react-native-passkeys takes and gives back, field for field: challenge, allowCredentials[].id, rpId,
 * and in the answer id, rawId, type, response.clientDataJSON, authenticatorData, signature and userHandle (the web
 * script's passkeyAssertionJson sends the same keys). The extra keys the library adds (clientExtensionResults,
 * authenticatorAttachment) are not read by the portal. So the answer goes back unchanged (only a missing `type` is
 * filled in, see readAssertion).
 *
 * The one gap is rpId: the iOS module requires it and the portal always sends it, but if it were ever missing the
 * relying party is the portal's host, which the app's webcredentials associated domain covers.
 */
import * as Passkeys from 'react-native-passkeys';

import { api } from '@/lib/api';

import {
  MESSAGES,
  SigninCancelled,
  SigninFailure,
  deviceFields,
  finishSignin,
  replayFirst,
  runSignin,
  type SigninOutcome,
} from './request';

/** The relying party of every passkey of the portal. */
export const PASSKEY_RP_ID = 'portal.coracoraresorts.com';

type GetRequest = Parameters<typeof Passkeys.get>[0];

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null);
const nonEmptyText = (value: unknown): value is string => typeof value === 'string' && value !== '';

export const PASSKEY_MESSAGES = {
  none: 'No passkey was found on this phone. Sign in another way.',
  unavailable: "This phone can't use a passkey right now. Sign in another way.",
} as const;

export type PasskeyFailureKind = 'cancelled' | 'no_passkey' | 'unavailable' | 'failed';

/**
 * What a native passkey error means. The library's errors are not uniform: iOS rejects with a coded exception
 * ("User cancelled the passkey interaction"), Android with the code "Passkey Get" and a message such as
 * "UserCancelled", "NoCredentials" or "NotSupported", and the web build with a DOMException (NotAllowedError when the
 * prompt is closed, as the portal's own script treats it). The words are matched in the name, code and message.
 */
export function classifyPasskeyError(error: unknown): PasskeyFailureKind {
  const parts = ['name', 'code', 'message'].map((key) => {
    const value = (error as Record<string, unknown> | null | undefined)?.[key];
    return typeof value === 'string' ? value : '';
  });
  const text = parts.join(' ').toLowerCase();
  if (/cancel|notallowed|not allowed|abort|interrupted|1001/.test(text)) return 'cancelled';
  if (/nocredential|no credential/.test(text)) return 'no_passkey';
  if (/notsupported|not supported|notconfigured|not configured|biometric|site association|pending passkey/.test(text)) return 'unavailable';
  return 'failed';
}

/** True when the person closed the passkey sheet. Also for the profile screen that adds passkeys. */
export function isPasskeyCancel(error: unknown): boolean {
  return classifyPasskeyError(error) === 'cancelled';
}

interface Challenge {
  challengeId: string;
  request: GetRequest;
}

/** Reads the answer of /auth/passkey/options. Anything else than a challenge and its options is a failure. */
function readOptions(data: unknown): Challenge {
  const root = record(data);
  const publicKey = record(record(root?.options)?.publicKey);
  if (!root || !nonEmptyText(root.challenge_id) || !publicKey || !nonEmptyText(publicKey.challenge)) {
    throw new SigninFailure(MESSAGES.passkey);
  }
  const rpId = nonEmptyText(publicKey.rpId) ? publicKey.rpId : PASSKEY_RP_ID;
  return { challengeId: root.challenge_id, request: { ...publicKey, rpId } as unknown as GetRequest };
}

/** The only credential type WebAuthn has, and the value the portal requires in `response.type`. */
const PUBLIC_KEY = 'public-key';

/**
 * The library's answer must carry what the portal reads; otherwise it is not worth a request. `type` is required by
 * the portal too: the library always sends "public-key", so a missing one is filled in (it can have no other value)
 * and any other value is refused.
 */
function readAssertion(credential: unknown): Json {
  const answer = record(credential);
  const inner = record(answer?.response);
  if (
    !answer ||
    !inner ||
    !nonEmptyText(answer.id) ||
    !nonEmptyText(inner.clientDataJSON) ||
    !nonEmptyText(inner.authenticatorData) ||
    !nonEmptyText(inner.signature) ||
    (answer.type !== undefined && answer.type !== PUBLIC_KEY)
  ) {
    throw new SigninFailure(MESSAGES.passkey);
  }
  return answer.type === undefined ? { ...answer, type: PUBLIC_KEY } : answer;
}

async function askPhone(request: GetRequest): Promise<unknown> {
  try {
    return await Passkeys.get(request);
  } catch (error) {
    switch (classifyPasskeyError(error)) {
      case 'cancelled':
        throw new SigninCancelled();
      case 'no_passkey':
        throw new SigninFailure(PASSKEY_MESSAGES.none);
      case 'unavailable':
        throw new SigninFailure(PASSKEY_MESSAGES.unavailable);
      default:
        throw new SigninFailure(MESSAGES.passkey);
    }
  }
}

/**
 * The whole passkey sign-in. Resolves with an outcome and never throws: closing the sheet is `cancelled` (nothing
 * to show), every other problem is `failed` with one sentence.
 */
export function signInWithPasskey(): Promise<SigninOutcome> {
  return runSignin(MESSAGES.passkey, async () => {
    await replayFirst();
    const { data } = await api.post<unknown>('/auth/passkey/options', {});
    const { challengeId, request } = readOptions(data);

    // The library answers null when the person backed out without an error.
    const credential = await askPhone(request);
    if (credential === null || credential === undefined) throw new SigninCancelled();

    return finishSignin(
      '/auth/passkey',
      { challenge_id: challengeId, response: readAssertion(credential), ...(await deviceFields()) },
      'passkey',
    );
  });
}
