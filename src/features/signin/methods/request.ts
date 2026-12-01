/**
 * What the three sign-in flows (passkey, Google, Apple) have in common: the device block every sign-in call sends,
 * the call itself, the hand-over to the auth core, and the sentences a person sees when something goes wrong.
 *
 * A flow never throws. It answers a SigninOutcome: signed in, cancelled (the person closed the system sheet or the
 * browser: nothing is shown) or failed (one plain sentence to show).
 */
import { ApiError, api, isApiError } from '@/lib/api';
import {
  acceptLogin,
  currentDeviceSecret,
  isPhoneSharedMode,
  parseLoginPayload,
  replayPendingLogouts,
  type DeviceBody,
  type LoginPayload,
  type LoginResult,
  type SignInMethod,
} from '@/lib/auth';
import { getDeviceInfo } from '@/lib/device';

export type SigninOutcome =
  | { status: 'signed_in'; result: LoginResult }
  | { status: 'cancelled' }
  | { status: 'failed'; message: string };

/** The person closed the passkey sheet, the Apple sheet or the browser. It is not an error and shows nothing. */
export class SigninCancelled extends Error {
  constructor() {
    super('The sign-in was cancelled.');
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'SigninCancelled';
  }
}

/** A failure whose message is already the sentence to show. */
export class SigninFailure extends Error {
  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'SigninFailure';
  }
}

export const MESSAGES = {
  passkey: "The passkey didn't work. Try again or sign in another way.",
  google: "Google sign-in didn't finish. Try again or sign in another way.",
  apple: "Apple sign-in didn't finish. Try again or sign in another way.",
  unavailable: 'This way of signing in is not available right now. Use your password.',
  tooMany: 'Too many tries. Wait a minute, then try again.',
} as const;

/** The server wants exactly this many characters for a device secret and answers 422 for anything else. */
const DEVICE_SECRET_LENGTH = 64;

/** How long a sign-in waits for parked logouts to be sent first (the same cap the password sign-in uses). */
const REPLAY_WAIT_MS = 4_000;

/**
 * The part of every sign-in body that is not the method's own proof: the device block, and the device secret this
 * phone already holds (so the server replaces this phone's trust row instead of adding one). A secret of the
 * wrong length is left out, because the server would refuse the whole sign-in over it.
 */
export async function deviceFields(): Promise<{ device: DeviceBody; device_secret?: string }> {
  const [info, secret] = await Promise.all([getDeviceInfo(), currentDeviceSecret()]);
  return {
    device: { ...info, shared: isPhoneSharedMode() },
    ...(typeof secret === 'string' && secret.length === DEVICE_SECRET_LENGTH ? { device_secret: secret } : {}),
  };
}

/**
 * Sends logouts that were parked while the phone was offline, before a new session starts. Waits at most four
 * seconds and never fails: a sign-in must not wait for this.
 */
export async function replayFirst(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      replayPendingLogouts(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, REPLAY_WAIT_MS);
      }),
    ]);
  } catch {
    // Parked logouts are retried later; they never block a sign-in.
  } finally {
    clearTimeout(timer);
  }
}

/** POST a sign-in call and read the answer. An answer without a token or a person is a failure, not a crash. */
export async function postSignin(path: string, body: Record<string, unknown>): Promise<LoginPayload> {
  const { data } = await api.post<unknown>(path, body);
  const payload = parseLoginPayload(data);
  if (!payload) {
    throw new ApiError({ status: 500, code: 'server_error', message: 'The server sent an answer the app could not read.' });
  }
  return payload;
}

/** The call, then the auth core: the token is kept, /me is read and the session moves on. */
export async function finishSignin(path: string, body: Record<string, unknown>, method: SignInMethod): Promise<LoginResult> {
  return acceptLogin(await postSignin(path, body), method);
}

/**
 * The sentence for an error. The server's own sentence is used for its refusals (400 and 422: "no staff account
 * is linked to this email", "that passkey isn't recognised"); the client's own sentences for a missing connection
 * are already plain; everything else gets the method's fallback.
 */
export function failureMessage(error: unknown, fallback: string): string {
  if (error instanceof SigninFailure) return error.message;
  if (isApiError(error)) {
    if (error.isNetwork()) return error.message;
    if (error.status === 429) return MESSAGES.tooMany;
    if (error.status === 404) return MESSAGES.unavailable;
    if ((error.status === 400 || error.status === 422) && error.message.trim() !== '') return error.message;
  }
  return fallback;
}

/** Runs one flow and turns whatever happens into an outcome. */
export async function runSignin(fallback: string, work: () => Promise<LoginResult>): Promise<SigninOutcome> {
  try {
    return { status: 'signed_in', result: await work() };
  } catch (error) {
    // A newer sign-in replaced this one (the auth core says "aborted"): nothing to tell the person.
    if (error instanceof SigninCancelled || (isApiError(error) && error.isAborted())) return { status: 'cancelled' };
    return { status: 'failed', message: failureMessage(error, fallback) };
  }
}
