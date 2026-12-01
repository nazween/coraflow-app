/**
 * The rules of the sign-in forms, as zod schemas for react-hook-form. They repeat the rules the server enforces
 * (portal: LoginController, ForcedFlowController, PasswordRecoveryController, PinRules) so that a mistake is
 * caught before a request is sent. The server stays the authority: its 422 messages are shown under the fields
 * as they come, and the sentences here are the same ones the server uses where the server has one.
 */
import { z } from 'zod';

/** What the server takes for a staff id (StaffLookup::MAX_LENGTH). */
export const STAFF_ID_MAX_LENGTH = 50;

/** The shortest password the portal accepts. */
export const PASSWORD_MIN_LENGTH = 8;

/** The PIN has 6 to 8 digits. */
export const PIN_MIN_LENGTH = 6;
export const PIN_MAX_LENGTH = 8;

/** A staff id as the person typed it, made ready to send: no blanks around it, capital letters. */
export function cleanStaffId(raw: string): string {
  return raw.trim().toUpperCase();
}

const staffId = z
  .string()
  .trim()
  .toUpperCase()
  .min(1, 'Enter your staff ID.')
  .max(STAFF_ID_MAX_LENGTH, 'That staff ID is too long.');

// ---------------------------------------------------------------------------------------------------------
// Sign in (the sign-in page: the Employee ID, then a password or a PIN)
// ---------------------------------------------------------------------------------------------------------

export const MESSAGE_EMPLOYEE_ID = 'Enter your employee ID.';
export const MESSAGE_EMPLOYEE_ID_LONG = 'That employee ID is too long.';
export const MESSAGE_PASSWORD_EMPTY = 'Enter your password.';
export const MESSAGE_PIN_EMPTY = 'Enter your PIN: 6 to 8 digits.';

/**
 * The Employee ID the page joins from its prefix and number (see employeeId.ts), as it is sent: not upper-cased, because the
 * server finds an account without regard to case and the website sends it as typed.
 */
const employeeId = z.string().trim().min(1, MESSAGE_EMPLOYEE_ID).max(STAFF_ID_MAX_LENGTH, MESSAGE_EMPLOYEE_ID_LONG);

export const passwordSignInSchema = z.object({
  employeeId,
  // The password is sent exactly as typed: a blank at either end may be part of it.
  password: z.string().min(1, MESSAGE_PASSWORD_EMPTY),
});
export type PasswordSignInValues = z.infer<typeof passwordSignInSchema>;

export const pinSignInSchema = z.object({
  employeeId,
  pin: z.string().regex(/^[0-9]{6,8}$/, MESSAGE_PIN_EMPTY),
});
export type PinSignInValues = z.infer<typeof pinSignInSchema>;

// ---------------------------------------------------------------------------------------------------------
// The forced new password (first sign-in, or after an admin reset)
// ---------------------------------------------------------------------------------------------------------

export const MESSAGE_PASSWORD_SHORT = 'The new password must be at least 8 characters.';
export const MESSAGE_PASSWORD_MISMATCH = 'The two passwords do not match.';
export const MESSAGE_PASSWORD_SAME = 'The new password must be different from the current password.';

export const forcedPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password.'),
    password: z.string().min(PASSWORD_MIN_LENGTH, MESSAGE_PASSWORD_SHORT),
    passwordConfirmation: z.string().min(1, 'Enter the new password again.'),
  })
  .superRefine((values, context) => {
    if (values.password.length < PASSWORD_MIN_LENGTH) return;
    if (values.password === values.currentPassword) {
      context.addIssue({ code: 'custom', path: ['password'], message: MESSAGE_PASSWORD_SAME });
    }
    if (values.passwordConfirmation !== '' && values.password !== values.passwordConfirmation) {
      context.addIssue({ code: 'custom', path: ['passwordConfirmation'], message: MESSAGE_PASSWORD_MISMATCH });
    }
  });
export type ForcedPasswordValues = z.infer<typeof forcedPasswordSchema>;

// ---------------------------------------------------------------------------------------------------------
// The forced new PIN
// ---------------------------------------------------------------------------------------------------------

export const MESSAGE_PIN_LENGTH = 'Use 6 to 8 digits.';
export const MESSAGE_PIN_EASY = 'That PIN is too easy to guess.';
export const MESSAGE_PIN_MISMATCH = 'The two PINs do not match.';

/** All one digit, or an unbroken run up or down by one (123456, 654321): the server refuses both. */
export function isEasyPin(pin: string): boolean {
  const digits = Array.from(pin, Number);
  if (digits.length === 0 || digits.some(Number.isNaN)) return false;
  if (digits.every((digit) => digit === digits[0])) return true;
  return [1, -1].some((step) => digits.every((digit, index) => index === 0 || digit - digits[index - 1] === step));
}

/**
 * The first reason a PIN is not acceptable, or null. A birth date is checked by the server only (the app does not
 * know it): that refusal arrives as a 422 under the PIN field.
 */
export function pinProblem(pin: string): string | null {
  if (!/^[0-9]{6,8}$/.test(pin)) return MESSAGE_PIN_LENGTH;
  if (isEasyPin(pin)) return MESSAGE_PIN_EASY;
  return null;
}

export const forcedPinSchema = z
  .object({
    pin: z.string(),
    pinConfirmation: z.string(),
    /** Only asked for when the server wants a recent full sign-in first (403 recent_auth_required). */
    currentPassword: z.string().optional(),
  })
  .superRefine((values, context) => {
    const reason = values.pin === '' ? 'Enter your new PIN.' : pinProblem(values.pin);
    if (reason) context.addIssue({ code: 'custom', path: ['pin'], message: reason });
    if (values.pinConfirmation === '') {
      context.addIssue({ code: 'custom', path: ['pinConfirmation'], message: 'Enter your new PIN again to confirm it.' });
    } else if (!reason && values.pin !== values.pinConfirmation) {
      context.addIssue({ code: 'custom', path: ['pinConfirmation'], message: MESSAGE_PIN_MISMATCH });
    }
  });
export type ForcedPinValues = z.infer<typeof forcedPinSchema>;

// ---------------------------------------------------------------------------------------------------------
// Forgot password
// ---------------------------------------------------------------------------------------------------------

/** Where the code goes. The server also knows "sms"; the app offers WhatsApp (which the server stores as sms) and email. */
export const RECOVERY_CHANNELS = ['whatsapp', 'email'] as const;
export type RecoveryChannel = (typeof RECOVERY_CHANNELS)[number];

export const recoveryRequestSchema = z.object({
  staffId,
  channel: z.enum(RECOVERY_CHANNELS),
});
export type RecoveryRequestValues = z.infer<typeof recoveryRequestSchema>;

/** The rule of POST /auth/password/reset, in the server's own words. */
export const MESSAGE_RECOVERY_PASSWORD = 'Use at least 8 characters, with an upper-case letter, a lower-case letter and a number.';

export const recoveryPasswordSchema = z
  .object({
    password: z
      .string()
      .min(PASSWORD_MIN_LENGTH, MESSAGE_RECOVERY_PASSWORD)
      .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/, MESSAGE_RECOVERY_PASSWORD),
    passwordConfirmation: z.string().min(1, 'Enter the new password again.'),
  })
  .superRefine((values, context) => {
    if (values.passwordConfirmation !== '' && values.password !== values.passwordConfirmation) {
      context.addIssue({ code: 'custom', path: ['passwordConfirmation'], message: MESSAGE_PASSWORD_MISMATCH });
    }
  });
export type RecoveryPasswordValues = z.infer<typeof recoveryPasswordSchema>;
