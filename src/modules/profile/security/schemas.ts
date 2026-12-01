/**
 * The payloads of the security endpoints (wave A plan 3.4, "Security endpoints") and what the app sends back.
 *
 * `GET /me/security` is parsed tolerantly on purpose, and every doubt goes the safe way: a value that is missing or of the wrong
 * type becomes "off" (no PIN state, nothing available, not connected), so the screen hides a row instead of offering one the
 * server did not promise. Only a body that is not an object at all is an error.
 *
 * Nothing here logs, and nothing keeps more of an answer than the fields the screen shows. A device secret, a password or an
 * identity token is never put in a message.
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------------------------------------
// GET /me/security
// ---------------------------------------------------------------------------------------------------------

export const PIN_STATES = ['none', 'active', 'locked', 'reset', 'unavailable'] as const;
export type PinStateName = (typeof PIN_STATES)[number];

const nullableText = z.string().nullable().catch(null);
const flag = z.boolean().catch(false);

/** The row of one passkey: its number (the key of the DELETE), its label and the two dates. A row without a number is dropped. */
export const passkeyItemSchema = z.object({
  id: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,17}$/)]).transform(String),
  label: z.string().catch(''),
  created_at: nullableText,
  last_used_at: nullableText,
});
export type PasskeyItemAnswer = z.infer<typeof passkeyItemSchema>;

export const securitySchema = z.object({
  pin: z
    .object({ state: z.enum(PIN_STATES).catch('unavailable'), set_at: nullableText })
    .catch({ state: 'unavailable', set_at: null }),
  passkeys: z
    // The items are checked one by one in api.ts, so that one bad row does not hide the others.
    .object({ available: flag, items: z.array(z.unknown()).catch([]) })
    .catch({ available: false, items: [] }),
  google: z
    .object({ available: flag, connected: flag, email: nullableText, connect_in_app: flag })
    .catch({ available: false, connected: false, email: null, connect_in_app: false }),
  apple: z
    .object({ available: flag, connected: flag, email: nullableText })
    .catch({ available: false, connected: false, email: null }),
  recent_auth: z.object({ fresh: flag, had_full_signin: flag }).catch({ fresh: false, had_full_signin: false }),
});
export type SecurityAnswer = z.infer<typeof securitySchema>;

// ---------------------------------------------------------------------------------------------------------
// The PIN
// ---------------------------------------------------------------------------------------------------------

/**
 * `PUT /me/pin` answers `{pin: "active", device_secret}`. The secret is null on a shared phone, and the answer is
 * `{data: null, meta: {replayed: true}}` when the first answer was lost and the same call is sent again (the portal does not keep
 * an answer that holds a secret): both mean "the PIN is set, no secret to store now".
 */
export const pinAnswerSchema = z
  .object({ device_secret: z.string().trim().min(1).nullable().catch(null) })
  .nullable()
  .catch(null);

// ---------------------------------------------------------------------------------------------------------
// Passkeys
// ---------------------------------------------------------------------------------------------------------

/** `POST /me/passkeys/options`: the challenge and the options for `Passkeys.create`. */
export const passkeyOptionsSchema = z.object({
  challenge_id: z.string().trim().min(1),
  options: z.record(z.string(), z.unknown()),
});

// ---------------------------------------------------------------------------------------------------------
// Google and Apple
// ---------------------------------------------------------------------------------------------------------

/** `POST /me/social/google/connect`: the page that starts the browser round trip. Only a web address is ever opened. */
export const googleConnectSchema = z.object({
  url: z.string().regex(/^https:\/\/\S+$/i),
  expires_in: z.number().catch(300),
});

/** The reason the server gives for a 409 on `POST /me/social/apple`: that Apple account belongs to another person. */
export const SOCIAL_TAKEN_REASON = 'taken';

/** The reason of a 403 that asks for the password again. */
export const RECENT_AUTH_REASON = 'recent_auth_required';

