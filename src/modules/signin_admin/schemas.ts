/**
 * The payload of the Sign-in methods endpoints (wave D plan section 5.9). Every answer, read or write, is the same
 * "state" of one person. The schemas strip keys they do not name, so that nothing the server might add later (a PIN
 * hash, a provider's account id, a credential key) can reach a screen or a log: the payload holds none of them today.
 */
import { z } from 'zod';

/** The four things a person's PIN can be (the server's own words). */
export const PIN_STATUSES = ['off', 'on', 'locked', 'reset'] as const;
export type PinStatus = (typeof PIN_STATUSES)[number];

/**
 * A whole number from the server. A number sent as text ("2") is accepted too; null, an empty string or a boolean is a
 * broken contract and fails, rather than being shown as 0.
 */
const count = z.union([z.number(), z.string().regex(/^\d+$/)])
  .transform(Number)
  .pipe(z.number().int().min(0));

/** An ISO 8601 date-time with the resort's offset, or null (never set, never used). */
const when = z.string().nullable().default(null);

export const pinSchema = z.object({
  status: z.enum(PIN_STATUSES),
  /** Only while the status is on or locked; a reset row keeps a stale date, which the server hides. */
  set_at: when,
  /** How many phones the person has trusted for the PIN. */
  devices: count,
});
export type PinState = z.infer<typeof pinSchema>;

/** One passkey: its own number (what the remove route needs), the label the person gave it and two dates. */
export const passkeySchema = z.object({
  id: z.coerce.number().int().positive(),
  label: z.string().default(''),
  added_at: when,
  last_used_at: when,
});
export type PasskeyRow = z.infer<typeof passkeySchema>;

/** Google or Apple: whether it is connected and the address the provider gave (it may be missing). */
export const socialSchema = z.object({
  connected: z.boolean(),
  email: z.string().nullable().default(null),
});
export type SocialState = z.infer<typeof socialSchema>;

export const signinStateSchema = z.object({
  pin: pinSchema,
  /** False for the shared sysadmin and security accounts. */
  can_use_pin: z.boolean(),
  /** False for the shared security account. */
  can_use_passkey: z.boolean(),
  passkeys: z.array(passkeySchema),
  google: socialSchema,
  apple: socialSchema,
});
export type SigninState = z.infer<typeof signinStateSchema>;

/** The two providers a person can connect. */
export const SOCIAL_PROVIDERS = ['google', 'apple'] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

/** `users.id` as it appears in the route: digits only, as the server's route says. Anything else is no person. */
export const PERSON_ID_PATTERN = /^[0-9]{1,18}$/;
