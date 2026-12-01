/**
 * A stand-in for the profile endpoints of the portal (wave A plan 3.4, task A-BE-40), for tests only. It keeps one person's profile
 * in memory and answers as the real routes do: the same JSON, the same 204, 403, 422 and 429. Everything here is made up: the
 * person, the numbers, the e-mail address and the code belong to nobody.
 *
 * The app's upload helper sends `PATCH /me/profile` as `POST` plus `X-HTTP-Method-Override: PATCH`; the fake server does not
 * apply the override, so the route is registered as POST here and the test reads `override` from the log.
 */
import { apiError, noContent, ok, validationFailed, type FakeRequest, type FakeServer } from '@/testing';

export const TEST_PASSWORD = 'current-password-1';
export const TEST_CODE = '123456';
export const TEST_SAVED_PHONE = '+9607000101';
export const TEST_NEW_PHONE_LOCAL = '7000202';
export const TEST_NEW_PHONE = `+960${TEST_NEW_PHONE_LOCAL}`;
export const TEST_NEW_PHONE_MASKED = '+960 *** 0202';

export interface ProfilePortal {
  user: {
    id: number;
    staff_id: string;
    name: string;
    email: string | null;
    phone_number: string | null;
    department: string | null;
    position: string | null;
    role: string | null;
    role_label: string | null;
    join_date: string | null;
    birthday: { day: number; month: number } | null;
    avatar_url: string;
  };
  verification: { email_verified: boolean; phone_verified: boolean; needs_verification: boolean };
  /** The full number a change waits for, or null. */
  pendingNumber: string | null;
  pendingExpiresAt: string;
  /** What the server stores; `GET` answers it as whatsapp or none. */
  channel: 'whatsapp' | 'none' | 'sms' | 'both' | null;
  canChangeContact: boolean;
  onIsland: Record<string, unknown>;
  links: { privacy_policy: string; delete_account: string };
  /** The code the next verification expects. */
  code: string;
  triesLeft: number;
  /** Seconds of the 429 the next verification mail answers, or 0. */
  emailWait: number;
  /** The verification mail went out this many times. */
  mailsSent: number;
  /** Numbers refused as "not on WhatsApp". */
  notOnWhatsApp: string[];
  /** WhatsApp is switched off on the portal: 409 whatsapp_disabled. */
  whatsappOff: boolean;
  /** A new photo makes this the next avatar address. */
  nextAvatar: string;
  password: string;
  /** Every code request: `undefined` for the saved number, else the number sent. */
  otpRequests: (string | undefined)[];
  /** What each `PATCH /me/profile` carried: the e-mail address text, and whether a photo part came with it. */
  profileWrites: { email: string | null; avatar: boolean }[];
}

export function createProfilePortal(overrides: Partial<ProfilePortal> = {}): ProfilePortal {
  const { user, verification, ...rest } = overrides;
  return {
    user: {
      id: 9004,
      staff_id: 'TEST0004',
      name: 'Test Employee',
      email: 'test.employee@example.test',
      phone_number: TEST_SAVED_PHONE,
      department: 'Test Kitchen',
      position: 'Test Cook',
      role: 'Employee',
      role_label: 'Employee',
      join_date: '2019-03-05',
      birthday: { day: 14, month: 3 },
      avatar_url: 'https://portal.example.test/assets/images/TEST0004.jpg?v=aaaa1111',
      ...user,
    },
    verification: { email_verified: true, phone_verified: true, needs_verification: false, ...verification },
    pendingNumber: null,
    pendingExpiresAt: new Date(Date.now() + 8 * 60_000).toISOString(),
    channel: 'whatsapp',
    canChangeContact: true,
    onIsland: { room: null, service_charge: null, city_ledger: null },
    links: { privacy_policy: 'https://portal.example.test/privacy-policy', delete_account: 'https://portal.example.test/account-deletion' },
    code: TEST_CODE,
    triesLeft: 3,
    emailWait: 0,
    mailsSent: 0,
    notOnWhatsApp: [],
    whatsappOff: false,
    nextAvatar: 'https://portal.example.test/assets/images/TEST0004.jpg?v=bbbb2222',
    password: TEST_PASSWORD,
    otpRequests: [],
    profileWrites: [],
    ...rest,
  };
}

/** The answer of `GET /me/profile`, as the portal builds it from the state. */
export function profileAnswer(portal: ProfilePortal) {
  const storedChannel = portal.channel === 'none' ? 'none' : 'whatsapp';
  return {
    user: { ...portal.user },
    verification: { ...portal.verification },
    pending_phone: portal.pendingNumber ? { masked: maskNumber(portal.pendingNumber), expires_at: portal.pendingExpiresAt } : null,
    notification_channel: storedChannel,
    can: { change_contact: portal.canChangeContact },
    on_island: portal.onIsland,
    links: portal.links,
  };
}

function maskNumber(number: string): string {
  return `+960 *** ${number.slice(-4)}`;
}

function fieldsOf(request: FakeRequest): Record<string, unknown> {
  return (request.body ?? {}) as Record<string, unknown>;
}

function fullSigninRequired() {
  return apiError('forbidden', 'Sign in with your password to change your email or phone.', 403, { reason: 'full_signin_required' });
}

/** Registers every profile route on `server` and returns the state the routes read and write. */
export function installProfileRoutes(server: FakeServer, overrides: Partial<ProfilePortal> = {}): ProfilePortal {
  const portal = createProfilePortal(overrides);

  server.get('/me/profile', () => ok(profileAnswer(portal)));

  // PATCH /me/profile arrives as POST + X-HTTP-Method-Override: PATCH (multipart).
  server.post(
    '/me/profile',
    (request) => {
      // The test environment's FormData is the standard one: the parts are read from `request.form`.
      const fromForm = request.form?.get('email');
      const fromBody = fieldsOf(request).email;
      const sentEmail = typeof fromForm === 'string' ? fromForm : typeof fromBody === 'string' ? fromBody : null;
      const email = sentEmail === null ? null : sentEmail.trim().toLowerCase();
      const avatar = request.form?.has('avatar') === true ? true : undefined;
      portal.profileWrites.push({ email: sentEmail, avatar: avatar === true });
      if (email === null && avatar === undefined) {
        return validationFailed({ avatar: ['Send a photo or a new email address.'], email: ['Send a photo or a new email address.'] });
      }
      let emailChanged = false;
      let mailSent: boolean | null = null;
      if (email !== null && email !== portal.user.email) {
        if (!portal.canChangeContact) return fullSigninRequired();
        if (email.includes('taken')) return validationFailed({ email: ['That email address is already in use.'] });
        portal.user.email = email;
        portal.verification.email_verified = false;
        portal.mailsSent += 1;
        emailChanged = true;
        mailSent = true;
      }
      let avatarChanged = false;
      if (avatar !== undefined) {
        portal.user.avatar_url = portal.nextAvatar;
        avatarChanged = true;
      }
      return ok(profileAnswer(portal), { email_changed: emailChanged, avatar_changed: avatarChanged, verification_email_sent: mailSent });
    },
    { idempotency: 'required' },
  );

  server.post(
    '/me/phone/otp',
    (request) => {
      const number = typeof fieldsOf(request).phone_number === 'string' ? (fieldsOf(request).phone_number as string) : undefined;
      portal.otpRequests.push(number);
      if (portal.whatsappOff) return apiError('conflict', 'WhatsApp messages are switched off right now.', 409, { reason: 'whatsapp_disabled' });
      if (number !== undefined && number !== portal.user.phone_number) {
        if (!portal.canChangeContact) return fullSigninRequired();
        if (portal.notOnWhatsApp.includes(number)) {
          return validationFailed({ phone_number: ['This phone number is not registered on WhatsApp. Please use a number that has WhatsApp.'] });
        }
        portal.pendingNumber = number;
        portal.pendingExpiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
        portal.triesLeft = 3;
        return ok({ sent_to: maskNumber(number), expires_in: 600, resend_in: 30, changing: true });
      }
      if (!portal.user.phone_number) return validationFailed({ phone_number: ['Add your phone number first.'] });
      portal.pendingNumber = null;
      portal.triesLeft = 3;
      return ok({ sent_to: portal.user.phone_number, expires_in: 600, resend_in: 30, changing: false });
    },
    { idempotency: 'required' },
  );

  server.post(
    '/me/phone/verify',
    (request) => {
      const otp = String(fieldsOf(request).otp ?? '');
      if (!/^\d{6}$/.test(otp)) return validationFailed({ otp: ['The code must be 6 digits.'] });
      if (portal.triesLeft <= 0) {
        return apiError('rate_limited', 'That code is locked for a moment.', 429, { reason: 'otp_locked', headers: { 'Retry-After': '60' } });
      }
      if (otp !== portal.code) {
        portal.triesLeft -= 1;
        const locked = portal.triesLeft === 0;
        return apiError('validation_failed', locked ? 'Too many tries.' : `That code is not right. You have ${portal.triesLeft} tries left.`, 422, {
          fields: { otp: [locked ? 'Too many tries.' : 'That code is not right.'] },
          reason: locked ? 'locked' : 'wrong_code',
          tries_left: portal.triesLeft,
        });
      }
      if (portal.pendingNumber) {
        portal.user.phone_number = portal.pendingNumber;
        portal.pendingNumber = null;
      }
      portal.verification.phone_verified = true;
      return ok({ phone_number: portal.user.phone_number, verification: { ...portal.verification } });
    },
    { idempotency: 'required' },
  );

  server.post(
    '/me/email/verification',
    () => {
      if (portal.verification.email_verified) return apiError('conflict', 'Your email is already verified.', 409, { reason: 'already_verified' });
      if (portal.emailWait > 0) return apiError('rate_limited', 'Wait a minute before asking for another link.', 429, {
          reason: 'resend_wait',
          headers: { 'Retry-After': String(portal.emailWait) },
        });
      portal.mailsSent += 1;
      portal.emailWait = 60;
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.patch(
    '/me/notification-channel',
    (request) => {
      const channel = fieldsOf(request).channel;
      if (channel !== 'whatsapp' && channel !== 'none') return validationFailed({ channel: ['Choose WhatsApp or Off.'] });
      portal.channel = channel;
      return ok({ channel });
    },
    { idempotency: 'required' },
  );

  server.post(
    '/me/password',
    (request) => {
      const body = fieldsOf(request);
      if (body.current_password !== portal.password) {
        return validationFailed({ current_password: ['Your current password is not correct.'] });
      }
      if (typeof body.password !== 'string' || body.password.length < 8) {
        return validationFailed({ password: ['The password must be at least 8 characters.'] });
      }
      if (body.password !== body.password_confirmation) {
        return validationFailed({ password: ['The two new passwords do not match.'] });
      }
      if (body.password === portal.password) {
        return validationFailed({ password: ['Choose a password that is different from your current one.'] });
      }
      portal.password = body.password;
      return noContent();
    },
    { idempotency: 'required' },
  );

  return portal;
}
