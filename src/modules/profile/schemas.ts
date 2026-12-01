/**
 * The payloads of the profile endpoints (wave A plan 3.4) and the rules of the three forms of this module: the e-mail address,
 * the new phone number and the password.
 *
 * `GET /me/profile` is parsed tolerantly on purpose. The portal writes the answer key by key and says that every part of
 * `on_island` may be null, so a value that is missing or of the wrong type becomes "not there" (null, false, a default) and the
 * screen leaves that row out. Only the person's id and staff ID are required: without them the answer is not a profile.
 *
 * Nothing here logs, and nothing keeps more of an answer than the fields the screens show.
 */
import { z } from 'zod';

import {
  MESSAGE_PASSWORD_MISMATCH,
  MESSAGE_PASSWORD_SAME,
  MESSAGE_PASSWORD_SHORT,
  PASSWORD_MIN_LENGTH,
} from '@/features/signin/schemas';

// ---------------------------------------------------------------------------------------------------------
// GET /me/profile
// ---------------------------------------------------------------------------------------------------------

/** The two notification channels the app offers and the server stores (decision D9): WhatsApp, or Off (`none`). */
export const CHANNELS = ['whatsapp', 'none'] as const;
export type Channel = (typeof CHANNELS)[number];

/** A text, or null for anything else (a missing key, a number, an object). */
const nullableText = z.string().nullable().catch(null);

/** A number, or a number written as text. `null`, a missing key and anything else that is not a number fail. */
const looseNumber = z.union([z.number(), z.string().trim().min(1)]).transform(Number).pipe(z.number());

/** A text, or a number written as one (a room number may arrive as either). */
const looseText = z.union([z.string().trim().min(1), z.number()]).transform(String);

const userSchema = z.object({
  id: looseNumber.pipe(z.number().int()),
  staff_id: z.string().trim().min(1),
  name: z.string().catch(''),
  email: nullableText,
  phone_number: nullableText,
  department: nullableText,
  position: nullableText,
  role: nullableText,
  role_label: nullableText,
  /** `YYYY-MM-DD`, or null when the portal could not read the column. */
  join_date: nullableText,
  /** The day and the month: the birth year is never sent. */
  birthday: z
    .object({ day: looseNumber.pipe(z.number().int().min(1).max(31)), month: looseNumber.pipe(z.number().int().min(1).max(12)) })
    .nullable()
    .catch(null),
  avatar_url: z.string().catch(''),
});

const verificationSchema = z.object({
  email_verified: z.boolean().catch(false),
  phone_verified: z.boolean().catch(false),
  needs_verification: z.boolean().catch(false),
});

const pendingPhoneSchema = z
  .object({ masked: z.string().min(1), expires_at: z.string().min(1) })
  .nullable()
  .catch(null);

const roomSchema = z
  .object({ room_number: looseText, block: looseText.nullable().catch(null) })
  .nullable()
  .catch(null);

const serviceChargeSchema = z
  .object({ month: z.string().min(1), amount: looseNumber })
  .nullable()
  .catch(null);

const cityLedgerSchema = z
  .object({
    amount: looseNumber,
    period: z.object({ from: z.string().min(1), to: z.string().min(1) }).nullable().catch(null),
  })
  .nullable()
  .catch(null);

/** Only a web address is ever opened from a link of the server. */
const webLinkSchema = z
  .string()
  .regex(/^https?:\/\/\S+$/i)
  .nullable()
  .catch(null);

export const profileSchema = z.object({
  user: userSchema,
  verification: verificationSchema.catch({ email_verified: false, phone_verified: false, needs_verification: false }),
  pending_phone: pendingPhoneSchema,
  // A stored `null`, `sms` or `both` already reads as `whatsapp` on the server; anything else unknown does here.
  notification_channel: z.enum(CHANNELS).catch('whatsapp'),
  can: z.object({ change_contact: z.boolean().catch(false) }).catch({ change_contact: false }),
  on_island: z
    .object({ room: roomSchema, service_charge: serviceChargeSchema, city_ledger: cityLedgerSchema })
    .catch({ room: null, service_charge: null, city_ledger: null }),
  links: z
    .object({ privacy_policy: webLinkSchema, delete_account: webLinkSchema })
    .catch({ privacy_policy: null, delete_account: null }),
});
export type ProfileAnswer = z.infer<typeof profileSchema>;

/** `meta` of `PATCH /me/profile`: what really changed. */
export const profileUpdateMetaSchema = z.object({
  email_changed: z.boolean().catch(false),
  avatar_changed: z.boolean().catch(false),
  /** null: the address did not change; false: it was saved but the mail could not be handed over. */
  verification_email_sent: z.boolean().nullable().catch(null),
});
export type ProfileUpdateMeta = z.infer<typeof profileUpdateMetaSchema>;

// ---------------------------------------------------------------------------------------------------------
// The phone check
// ---------------------------------------------------------------------------------------------------------

/** The code lives ten minutes (the website's rule). */
export const OTP_LIFETIME_SECONDS = 600;
/** One request every 30 seconds. */
export const OTP_RESEND_SECONDS = 30;
/** Three wrong tries. */
export const OTP_TRIES = 3;

/** `POST /me/phone/otp`. */
export const phoneCodeSchema = z.object({
  /** The number the code went to, masked when it is a new one. */
  sent_to: z.string().catch(''),
  expires_in: looseNumber.pipe(z.number().int().positive()).catch(OTP_LIFETIME_SECONDS),
  resend_in: looseNumber.pipe(z.number().int().min(0)).catch(OTP_RESEND_SECONDS),
  changing: z.boolean().catch(false),
});
export type PhoneCodeAnswer = z.infer<typeof phoneCodeSchema>;

/** `POST /me/phone/verify`. */
export const phoneVerifiedSchema = z.object({
  phone_number: z.string().catch(''),
  verification: verificationSchema.catch({ email_verified: false, phone_verified: true, needs_verification: false }),
});
export type PhoneVerifiedAnswer = z.infer<typeof phoneVerifiedSchema>;

/** The country code in front of the seven digits (the only country the sheet offers). */
export const PHONE_PREFIX = '+960';
/** A Maldives number has seven digits and starts with 7 or 9. */
export const PHONE_DIGITS = 7;

export const MESSAGE_PHONE_LENGTH = `Enter the ${PHONE_DIGITS} digits of your number.`;
export const MESSAGE_PHONE_START = 'Maldives numbers start with 7 or 9.';

/** Only the digits of what was typed, at most seven: a pasted "+960 700 0000" or "700-0000" gives the seven that count. */
export function localDigits(input: string): string {
  let digits = input.replace(/\D/g, '');
  // A whole number pasted with its country code.
  if (digits.length > PHONE_DIGITS && digits.startsWith('960')) digits = digits.slice(3);
  return digits.slice(0, PHONE_DIGITS);
}

/** Why the digits cannot be sent yet, in a sentence, or null when they can. */
export function phoneProblem(digits: string): string | null {
  if (digits.length !== PHONE_DIGITS) return MESSAGE_PHONE_LENGTH;
  if (digits[0] !== '7' && digits[0] !== '9') return MESSAGE_PHONE_START;
  return null;
}

/** What the server is sent: the international form, `+960` and the seven digits. */
export function internationalNumber(digits: string): string {
  return `${PHONE_PREFIX}${digits}`;
}

// ---------------------------------------------------------------------------------------------------------
// The e-mail address
// ---------------------------------------------------------------------------------------------------------

export const EMAIL_MAX_LENGTH = 255;
export const MESSAGE_EMAIL_REQUIRED = 'Enter your email address.';
export const MESSAGE_EMAIL_INVALID = 'Enter a valid email address.';
export const MESSAGE_EMAIL_LONG = `An email address can have at most ${EMAIL_MAX_LENGTH} characters.`;

/** Something, an @, something, a dot and something, with no spaces: the server makes the real check. */
const LOOKS_LIKE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const emailFormSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, MESSAGE_EMAIL_REQUIRED)
    .max(EMAIL_MAX_LENGTH, MESSAGE_EMAIL_LONG)
    .refine((value) => LOOKS_LIKE_EMAIL.test(value), MESSAGE_EMAIL_INVALID),
});
export type EmailFormValues = z.infer<typeof emailFormSchema>;

// ---------------------------------------------------------------------------------------------------------
// The password
// ---------------------------------------------------------------------------------------------------------

export { PASSWORD_MIN_LENGTH, MESSAGE_PASSWORD_MISMATCH, MESSAGE_PASSWORD_SAME, MESSAGE_PASSWORD_SHORT };

/**
 * The signed-in password change has the rules of the forced one: the current password, a new one of at least eight characters
 * that differs from it, and the new one typed twice (decision D7). One definition serves both.
 */
export { forcedPasswordSchema as passwordFormSchema } from '@/features/signin/schemas';
export type { ForcedPasswordValues as PasswordFormValues } from '@/features/signin/schemas';

/** The line under the new password (the mockup's words are the plan's: acceptance 9). */
export const PASSWORD_RULE_LINE = 'At least 8 characters, different from your current password';
