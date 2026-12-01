/**
 * The calls of the Email authentication screen (wave-D.md section 5.8, rows SET-10 and SET-11). Every answer is checked with
 * a zod schema before a screen sees it. All of them need `settings.email_auth` (role exactly Admin: a Super Admin is refused
 * with a 403, as on the website).
 *
 *   GET  /admin/settings/email-authentication        host, port, encryption, username, from address and name, password_configured
 *   PUT  /admin/settings/email-authentication        the same fields; smtp_password only when one was typed (empty keeps the saved one)
 *   POST /admin/settings/email-authentication/test   ONE test email, to the signed-in person's own address; 3 a minute
 *
 * Writes carry a new Idempotency-Key for every call (the client makes it). The test email uses the SAVED settings, so the
 * screen asks for a save first when the form has unsaved changes.
 */
import { api, isApiError, type ApiMeta } from '@/lib/api';

import { mailSettingsSchema, testAnswerSchema, type MailBody, type MailSettings, type TestAnswer } from './schemas';

const BASE = '/admin/settings/email-authentication';

export interface Answer<T> {
  data: T;
  meta: ApiMeta;
}

export async function fetchMailSettings(signal?: AbortSignal): Promise<Answer<MailSettings>> {
  const result = await api.get<unknown>(BASE, { signal });
  return { data: mailSettingsSchema.parse(result.data), meta: result.meta };
}

/** Saves the form and answers the settings as the server holds them now (never the password). */
export async function saveMailSettings(body: MailBody): Promise<MailSettings> {
  const result = await api.put<unknown>(BASE, body);
  return mailSettingsSchema.parse(result.data);
}

/** Sends one test email to the caller's own address, through the saved settings. 429 after three in a minute. */
export async function sendTestEmail(): Promise<TestAnswer> {
  const result = await api.post<unknown>(`${BASE}/test`, {});
  return testAnswerSchema.parse(result.data);
}

/** 429: the minute's budget of test emails is used up. */
export function isRateLimited(error: unknown): boolean {
  return isApiError(error) && error.status === 429;
}
