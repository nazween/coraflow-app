/**
 * The calls of the Notifications screens (wave-D.md section 5.8, rows SET-03 to SET-09). Every answer is checked with a zod
 * schema before a screen sees it. Every endpoint needs `settings.access` (role Admin or Super Admin); the server refuses
 * anyone else with a 403.
 *
 *   GET  /admin/notification-settings                    channels, preferred channel, gateway (no key), exit pass
 *   PUT  /admin/notification-settings/channels           {email_enabled, whatsapp_enabled}      both, always
 *   PUT  /admin/notification-settings/exit-pass          {whatsapp_enabled, email_enabled}      both, always
 *   PUT  /admin/notification-settings/evolution          {api_key?, base_url?, instance?}       an empty key keeps the saved one
 *   GET  /admin/notification-settings/whatsapp[?fresh=1] {enabled, connected, state, message, checked_at}
 *   POST /admin/notification-settings/whatsapp/pair      {qr_code | null, message}              6 a minute; 502 gateway failure
 *   POST /admin/notification-settings/whatsapp/test      {kind: 'message', phone_number, message?} -> {ok, message}; 3 a minute
 *
 * The server keeps the gateway's answer for 30 seconds, so `fresh=1` is sent only when a person asked for it ("Check status")
 * or while the QR code is on screen (the 5-second poll). Opening the screen never sends it.
 *
 * Writes carry an Idempotency-Key (the client makes a new one for each call). Nothing here retries a write: the test message
 * really sends a WhatsApp message from the resort phone, so it is sent when a person taps and never again by itself.
 */
import { api, isApiError, type ApiMeta } from '@/lib/api';

import {
  notificationSettingsSchema,
  pairAnswerSchema,
  qrImageUri,
  testAnswerSchema,
  whatsappStatusSchema,
  type Channels,
  type ExitPassChannels,
  type NotificationSettings,
  type TestAnswer,
  type WhatsAppStatus,
} from './schemas';

const BASE = '/admin/notification-settings';

export interface Answer<T> {
  data: T;
  meta: ApiMeta;
}

/** The whole screen: switches, gateway and exit pass. */
export async function fetchNotificationSettings(signal?: AbortSignal): Promise<Answer<NotificationSettings>> {
  const result = await api.get<unknown>(BASE, { signal });
  return { data: notificationSettingsSchema.parse(result.data), meta: result.meta };
}

/**
 * The WhatsApp state. Without `fresh` the server may answer from its 30-second memory (what the screen asks when it opens);
 * with `fresh` it asks the gateway now (what "Check status" and the pairing poll ask).
 */
export async function fetchWhatsAppStatus(options: { fresh?: boolean; signal?: AbortSignal } = {}): Promise<Answer<WhatsAppStatus>> {
  const result = await api.get<unknown>(`${BASE}/whatsapp`, {
    signal: options.signal,
    ...(options.fresh ? { query: { fresh: '1' } } : {}),
  });
  return { data: whatsappStatusSchema.parse(result.data), meta: result.meta };
}

/** Saves both channel switches and answers the whole screen as the server holds it now. */
export async function saveChannels(body: Channels): Promise<NotificationSettings> {
  const result = await api.put<unknown>(`${BASE}/channels`, body);
  return notificationSettingsSchema.parse(result.data);
}

/** Saves both exit pass switches and answers the whole screen. */
export async function saveExitPass(body: ExitPassChannels): Promise<NotificationSettings> {
  const result = await api.put<unknown>(`${BASE}/exit-pass`, body);
  return notificationSettingsSchema.parse(result.data);
}

/** Saves the gateway address, instance and (only when given) key, and answers the whole screen. No key comes back. */
export async function saveGateway(body: { base_url: string; instance: string; api_key?: string }): Promise<NotificationSettings> {
  const result = await api.put<unknown>(`${BASE}/evolution`, body);
  return notificationSettingsSchema.parse(result.data);
}

export interface PairingCode {
  /** The QR image to draw, or null when the phone turned out to be connected already. */
  image: string | null;
  message: string;
}

/**
 * Asks the gateway for a fresh QR code. A 429 (6 a minute) and a 502 (the gateway could not start pairing) are thrown as
 * ApiErrors; see `isRateLimited` and `isGatewayFailure`. An answer whose picture cannot be drawn is a gateway failure too.
 */
export async function requestPairing(): Promise<PairingCode> {
  const result = await api.post<unknown>(`${BASE}/whatsapp/pair`, {});
  const answer = pairAnswerSchema.parse(result.data);
  const image = qrImageUri(answer.qr_code);
  if (answer.qr_code !== null && image === null) {
    throw new GatewayAnswerError();
  }
  return { image, message: answer.message };
}

/** The pairing answer had a code the screen cannot draw. */
export class GatewayAnswerError extends Error {
  constructor() {
    super('The gateway sent a QR code that cannot be shown.');
    this.name = 'GatewayAnswerError';
  }
}

/**
 * Sends ONE real WhatsApp message from the resort phone. The caller makes the Idempotency-Key and keeps it for a repeat of
 * the same message after an answer that never arrived, so that the server replays its first answer instead of sending again.
 */
export async function sendTestMessage(body: { kind: 'message'; phone_number: string; message?: string }, idempotencyKey: string): Promise<TestAnswer> {
  const result = await api.post<unknown>(`${BASE}/whatsapp/test`, body, { idempotencyKey });
  return testAnswerSchema.parse(result.data);
}

/** 429: the minute's budget is used up. */
export function isRateLimited(error: unknown): boolean {
  return isApiError(error) && error.status === 429;
}

/** The gateway could not do it: 502 `upstream_failed`, or an answer the screen cannot use. */
export function isGatewayFailure(error: unknown): boolean {
  if (error instanceof GatewayAnswerError) return true;
  return isApiError(error) && (error.status === 502 || error.code === 'upstream_failed');
}

/**
 * Answers after which the message may still have gone out (or may still be going out): no answer at all or a timeout, 409
 * idempotency_in_progress (the first send is still running under this key) and any 5xx (a proxy may give up while PHP is
 * still sending). After these the kept key is used again for the same message.
 */
export function mayHaveBeenSent(error: unknown): boolean {
  if (!isApiError(error)) return false;
  if (error.isNetwork()) return true;
  if (error.status === 409 && error.code === 'idempotency_in_progress') return true;
  return error.status >= 500;
}
