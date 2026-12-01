/**
 * Forgot password by code (parity AUTH-06 and AUTH-07): three public calls, none of which needs a sign-in.
 *
 *   POST /auth/password/otp          {user_id, channel}                                    200, the same for every id
 *   POST /auth/password/otp/verify   {user_id, otp}                                        {reset_ticket} (422 fields.otp)
 *   POST /auth/password/reset        {reset_ticket, password, password_confirmation, device}   the login payload
 *
 * The last one signs this phone in: its answer goes to the auth core's acceptLogin(payload, "otp_reset"), so the
 * session changes and the shell moves on. Every function rejects with the API client's ApiError, which the screen
 * turns into sentences. The code, the ticket and the password are never logged or stored.
 */
import { ApiError, api } from '@/lib/api';
import { acceptLogin, isPhoneSharedMode, type LoginPayload, type LoginResult } from '@/lib/auth';
import { getDeviceInfo } from '@/lib/device';

import { cleanStaffId, type RecoveryChannel } from './schemas';

/** A new code may be asked for this many seconds after the last one (the server keeps its own limits too). */
export const RESEND_AFTER_SECONDS = 30;

/** How a sentence names the place the code was sent to. */
const CHANNEL_WORDS: Record<RecoveryChannel, string> = {
  whatsapp: 'WhatsApp number',
  email: 'email address',
};

export interface CodeRequested {
  /**
   * The sentence to show after asking. It is the same for every staff id, so it never says whether the id exists:
   * "If that staff ID is registered, a code has been sent to its WhatsApp number."
   */
  message: string;
  /** Seconds the code stays valid. */
  expiresIn: number;
}

export interface CodeChecked {
  /** One-time ticket for the password step. Keep it in memory only. */
  resetTicket: string;
  /** Seconds the ticket stays valid. */
  expiresIn: number;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

function unreadable(): ApiError {
  return new ApiError({ status: 500, code: 'server_error', message: 'The server sent an answer the app could not read.' });
}

/** The enumeration-safe sentence, built here when the server's answer does not carry one. */
export function codeSentMessage(channel: RecoveryChannel): string {
  return `If that staff ID is registered, a code has been sent to its ${CHANNEL_WORDS[channel]}.`;
}

/** Asks for a code. The answer is the same whether or not the id exists; a 429 means this address asked too often. */
export async function requestResetCode(input: { staffId: string; channel: RecoveryChannel }): Promise<CodeRequested> {
  const { data } = await api.post<unknown>('/auth/password/otp', {
    user_id: cleanStaffId(input.staffId),
    channel: input.channel,
  });
  const body = isObject(data) ? data : {};
  return {
    message: typeof body.message === 'string' && body.message !== '' ? body.message : codeSentMessage(input.channel),
    expiresIn: typeof body.expires_in === 'number' ? body.expires_in : 600,
  };
}

/** Checks the six digits. A wrong or expired code is a 422 with `fields.otp`; too many tries is a 429. */
export async function verifyResetCode(input: { staffId: string; code: string }): Promise<CodeChecked> {
  const { data } = await api.post<unknown>('/auth/password/otp/verify', {
    user_id: cleanStaffId(input.staffId),
    otp: input.code,
  });
  if (!isObject(data) || typeof data.reset_ticket !== 'string' || data.reset_ticket === '') throw unreadable();
  return { resetTicket: data.reset_ticket, expiresIn: typeof data.expires_in === 'number' ? data.expires_in : 600 };
}

/**
 * Sets the new password with the ticket and signs this phone in. A 422 carries `fields.password` (the rule) or
 * `fields.reset_ticket` (the ticket expired or was already used: ask for a new code).
 */
export async function resetPassword(input: {
  resetTicket: string;
  password: string;
  passwordConfirmation: string;
}): Promise<LoginResult> {
  const device = { ...(await getDeviceInfo()), shared: isPhoneSharedMode() };
  const { data } = await api.post<unknown>('/auth/password/reset', {
    reset_ticket: input.resetTicket,
    password: input.password,
    password_confirmation: input.passwordConfirmation,
    device,
  });
  if (!isObject(data)) throw unreadable();
  // acceptLogin reads the payload defensively and fails with a clear error when it has no token or person.
  return acceptLogin(data as unknown as LoginPayload, 'otp_reset');
}
