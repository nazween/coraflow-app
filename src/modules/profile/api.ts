/**
 * The calls of the Profile module (wave A plan 3.4, "Core endpoints"). Every path is under `/me`. Answers are parsed with the
 * schemas of `schemas.ts` and mapped here, so a screen only ever sees the shapes below.
 *
 *   GET    /me/profile                the person's own record
 *   PATCH  /me/profile                multipart `avatar` and/or `email`; the client sends it as POST + X-HTTP-Method-Override
 *   POST   /me/phone/otp              {phone_number?}: a code on WhatsApp for the saved number, or for a new one
 *   POST   /me/phone/verify           {otp}: the new number replaces the saved one when the code is right
 *   POST   /me/email/verification     the verification mail again (204)
 *   PATCH  /me/notification-channel   {channel: whatsapp | none}
 *   POST   /me/password               {current_password, password, password_confirmation} (204)
 *
 * Writes carry a new Idempotency-Key on every call (the client makes it). None of these is queued in the outbox: each one needs
 * the answer of the server (a code, a field error), so the screens check the connection first (`requireOnline`).
 */
import { api } from '@/lib/api';
import { appendFile, type FormFileSource } from '@/lib/files';

import {
  OTP_LIFETIME_SECONDS,
  OTP_RESEND_SECONDS,
  phoneCodeSchema,
  phoneVerifiedSchema,
  profileSchema,
  profileUpdateMetaSchema,
  type Channel,
  type ProfileAnswer,
} from './schemas';

// ---------------------------------------------------------------------------------------------------------
// What the screens read
// ---------------------------------------------------------------------------------------------------------

export interface ProfileUser {
  id: number;
  staffId: string;
  name: string;
  email: string | null;
  /** The saved number, whole (it is the owner's own). */
  phoneNumber: string | null;
  department: string | null;
  position: string | null;
  /** The stored role: Admin, HOD, Employee, Security. */
  role: string | null;
  /** The role as a person reads it: Administrator, Head of Department, Employee, Security. */
  roleLabel: string | null;
  /** `YYYY-MM-DD`, or null. */
  joinDate: string | null;
  birthday: { day: number; month: number } | null;
  avatarUrl: string;
}

export interface Verification {
  emailVerified: boolean;
  phoneVerified: boolean;
  needsVerification: boolean;
}

export interface PendingPhone {
  /** The new number, masked: only the country code and the last four digits show. */
  masked: string;
  /** ISO 8601 with the offset. */
  expiresAt: string;
}

export interface IslandRoom {
  roomNumber: string;
  block: string | null;
}

export interface IslandServiceCharge {
  /** `YYYY-MM` */
  month: string;
  amount: number;
}

export interface IslandLedger {
  amount: number;
  period: { from: string; to: string } | null;
}

export interface Profile {
  user: ProfileUser;
  verification: Verification;
  pendingPhone: PendingPhone | null;
  channel: Channel;
  /** True when the token had a password sign-in, which a change of e-mail address or phone number needs. */
  canChangeContact: boolean;
  onIsland: { room: IslandRoom | null; serviceCharge: IslandServiceCharge | null; cityLedger: IslandLedger | null };
  links: { privacyPolicy: string | null; deleteAccount: string | null };
}

/** The answer of `POST /me/phone/otp`, in seconds as the server sends them. */
export interface PhoneCode {
  sentTo: string;
  expiresIn: number;
  resendIn: number;
  /** True when the code went to a new number, not the saved one. */
  changing: boolean;
}

export interface PhoneVerified {
  phoneNumber: string;
  verification: Verification;
}

export interface UpdateOutcome {
  profile: Profile;
  emailChanged: boolean;
  avatarChanged: boolean;
  /** null: the address did not change; false: it was saved but the mail could not be handed over. */
  verificationEmailSent: boolean | null;
}

// ---------------------------------------------------------------------------------------------------------
// Mappers
// ---------------------------------------------------------------------------------------------------------

export function toProfile(raw: ProfileAnswer): Profile {
  const { user, verification, on_island: island, links } = raw;
  return {
    user: {
      id: user.id,
      staffId: user.staff_id,
      name: user.name,
      email: nonBlank(user.email),
      phoneNumber: nonBlank(user.phone_number),
      department: nonBlank(user.department),
      position: nonBlank(user.position),
      role: nonBlank(user.role),
      roleLabel: nonBlank(user.role_label),
      joinDate: nonBlank(user.join_date),
      birthday: user.birthday,
      avatarUrl: user.avatar_url,
    },
    verification: {
      emailVerified: verification.email_verified,
      phoneVerified: verification.phone_verified,
      needsVerification: verification.needs_verification,
    },
    pendingPhone: raw.pending_phone ? { masked: raw.pending_phone.masked, expiresAt: raw.pending_phone.expires_at } : null,
    channel: raw.notification_channel,
    canChangeContact: raw.can.change_contact,
    onIsland: {
      room: island.room ? { roomNumber: island.room.room_number, block: island.room.block } : null,
      serviceCharge: island.service_charge ? { month: island.service_charge.month, amount: island.service_charge.amount } : null,
      cityLedger: island.city_ledger ? { amount: island.city_ledger.amount, period: island.city_ledger.period } : null,
    },
    links: { privacyPolicy: links.privacy_policy, deleteAccount: links.delete_account },
  };
}

/** Parses the data of `GET /me/profile` (or `PATCH /me/profile`). Throws a ZodError when it is not a profile. */
export function parseProfile(data: unknown): Profile {
  return toProfile(profileSchema.parse(data));
}

function nonBlank(value: string | null): string | null {
  if (value === null) return null;
  const text = value.trim();
  return text === '' ? null : text;
}

// ---------------------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------------------

export async function fetchProfile(signal?: AbortSignal): Promise<Profile> {
  const result = await api.get<unknown>('/me/profile', { signal });
  return parseProfile(result.data);
}

// ---------------------------------------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------------------------------------

/** The upload helper sends a PATCH with a form as POST plus `X-HTTP-Method-Override: PATCH`, because PHP does not read a multipart PATCH. */
async function patchProfile(form: FormData): Promise<UpdateOutcome> {
  const result = await api.upload<unknown, Record<string, unknown>>('/me/profile', form, { method: 'PATCH' });
  const meta = profileUpdateMetaSchema.parse(result.meta ?? {});
  return {
    profile: parseProfile(result.data),
    emailChanged: meta.email_changed,
    avatarChanged: meta.avatar_changed,
    verificationEmailSent: meta.verification_email_sent,
  };
}

/** A new photo: a picked image (or anything with a URI), sent as the `avatar` part. */
export function updateAvatar(file: FormFileSource): Promise<UpdateOutcome> {
  const form = new FormData();
  appendFile(form, 'avatar', file);
  return patchProfile(form);
}

/** A new e-mail address. The portal resets the verification and sends the mail once. */
export function updateEmail(email: string): Promise<UpdateOutcome> {
  const form = new FormData();
  form.append('email', email.trim());
  return patchProfile(form);
}

/**
 * Asks for a code on WhatsApp. Without a number it goes to the saved one ("Verify"); with one it goes to that NEW number
 * (international form), which the portal then holds as `pending_phone` until the code is entered.
 */
export async function sendPhoneCode(phoneNumber?: string): Promise<PhoneCode> {
  const result = await api.post<unknown>('/me/phone/otp', phoneNumber ? { phone_number: phoneNumber } : {});
  const code = phoneCodeSchema.parse(result.data);
  return {
    sentTo: code.sent_to,
    expiresIn: code.expires_in > 0 ? code.expires_in : OTP_LIFETIME_SECONDS,
    resendIn: code.resend_in >= 0 ? code.resend_in : OTP_RESEND_SECONDS,
    changing: code.changing,
  };
}

/** Checks the six digits. A wrong code is a 422 on `otp` with `tries_left` among the extras of the error. */
export async function verifyPhoneCode(otp: string): Promise<PhoneVerified> {
  const result = await api.post<unknown>('/me/phone/verify', { otp });
  const verified = phoneVerifiedSchema.parse(result.data);
  return {
    phoneNumber: verified.phone_number,
    verification: {
      emailVerified: verified.verification.email_verified,
      phoneVerified: verified.verification.phone_verified,
      needsVerification: verified.verification.needs_verification,
    },
  };
}

/** Sends the verification mail again. 409 `already_verified`, 429 `resend_wait` (one a minute) and 500 are the refusals. */
export async function sendEmailVerification(): Promise<void> {
  await api.post<null>('/me/email/verification');
}

/** Saves WhatsApp or Off. `none` stops WhatsApp messages only; app notifications continue. */
export async function saveChannel(channel: Channel): Promise<void> {
  await api.patch<unknown>('/me/notification-channel', { channel });
}

export interface PasswordChange {
  currentPassword: string;
  password: string;
  passwordConfirmation: string;
}

/** Changes the password (204). Wrong current password: 422 `current_password`; five wrong tries in 15 minutes: 429. */
export async function changePassword(values: PasswordChange): Promise<void> {
  await api.post<null>('/me/password', {
    current_password: values.currentPassword,
    password: values.password,
    password_confirmation: values.passwordConfirmation,
  });
}
