/**
 * The shapes of the Notifications answers (wave-D.md section 5.8, rows SET-03 to SET-09), the bodies the app sends back and
 * the rules of the two forms (the gateway settings and the test message).
 *
 * Rules that shape this file:
 *  - No answer holds a key (decision D12). The gateway shows only `key_configured`, and the schemas have no place to keep a
 *    key, so a key can never reach the screen. An empty `api_key` in a save means "keep the saved one": the body builder
 *    leaves it out.
 *  - Both switch groups send BOTH booleans of the group. A partial body is a 422 on the server (it would otherwise switch the
 *    missing one off), and the builders below take the whole group plus the one change.
 *  - The server stays the authority on every rule; its own sentences are shown when it refuses a value.
 */
import { z } from 'zod';

const textOrNull = z.string().nullish().transform((value) => value ?? null);
const textOrEmpty = z.string().nullish().transform((value) => value ?? '');

// ---------------------------------------------------------------------------------------------------------
// GET /admin/notification-settings (SET-03) and the two switch groups (SET-04, SET-09)
// ---------------------------------------------------------------------------------------------------------

export const channelsSchema = z.object({ email_enabled: z.boolean(), whatsapp_enabled: z.boolean() });
export type Channels = z.infer<typeof channelsSchema>;

export const exitPassSchema = z.object({ whatsapp_enabled: z.boolean(), email_enabled: z.boolean() });
export type ExitPassChannels = z.infer<typeof exitPassSchema>;

export const gatewaySchema = z.object({
  provider: textOrEmpty,
  base_url: textOrEmpty,
  instance: textOrEmpty,
  key_configured: z.boolean().default(false),
});
export type Gateway = z.infer<typeof gatewaySchema>;

export const notificationSettingsSchema = z.object({
  channels: channelsSchema,
  preferred_mobile_channel: textOrNull,
  gateway: gatewaySchema,
  exit_pass: exitPassSchema,
});
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

/** The body of `PUT .../channels`: both booleans, the one that changed and the one that did not. */
export function channelsBody(current: Channels, change: Partial<Channels>): Channels {
  return {
    email_enabled: change.email_enabled ?? current.email_enabled,
    whatsapp_enabled: change.whatsapp_enabled ?? current.whatsapp_enabled,
  };
}

/** The body of `PUT .../exit-pass`: both booleans. */
export function exitPassBody(current: ExitPassChannels, change: Partial<ExitPassChannels>): ExitPassChannels {
  return {
    whatsapp_enabled: change.whatsapp_enabled ?? current.whatsapp_enabled,
    email_enabled: change.email_enabled ?? current.email_enabled,
  };
}

// ---------------------------------------------------------------------------------------------------------
// GET /admin/notification-settings/whatsapp (SET-06)
// ---------------------------------------------------------------------------------------------------------

/**
 * The server's own state words: `open` (connected), `connecting`, `close`, `offline` (the gateway did not answer),
 * `disabled` (WhatsApp is switched off or has no key) and `unknown`. Anything else is kept as text and shown as Disconnected.
 */
export const whatsappStatusSchema = z.object({
  enabled: z.boolean().default(false),
  connected: z.boolean().default(false),
  state: z.string().default('unknown'),
  message: textOrNull,
  checked_at: textOrNull,
});
export type WhatsAppStatus = z.infer<typeof whatsappStatusSchema>;

// ---------------------------------------------------------------------------------------------------------
// POST .../whatsapp/pair (SET-07)
// ---------------------------------------------------------------------------------------------------------

export const pairAnswerSchema = z.object({
  /** The QR image as a data URI, or null when the phone is already connected. */
  qr_code: textOrNull,
  message: textOrEmpty,
});
export type PairAnswer = z.infer<typeof pairAnswerSchema>;

/**
 * The image to draw for the gateway's `qr_code`. The server sends a PNG data URI. A bare base64 string is given the PNG
 * header, and anything that is not an image (a link, an empty string) answers null: the screen never loads an address the
 * gateway chose, and never draws a broken picture.
 */
export function qrImageUri(raw: string | null): string | null {
  if (raw === null) return null;
  const text = raw.trim();
  if (text === '') return null;
  if (/^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+$/i.test(text)) return text;
  if (/^[A-Za-z0-9+/]+=*$/.test(text) && text.length >= 16) return `data:image/png;base64,${text}`;
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// POST .../whatsapp/test (SET-08)
// ---------------------------------------------------------------------------------------------------------

export const testAnswerSchema = z.object({ ok: z.boolean(), message: textOrEmpty });
export type TestAnswer = z.infer<typeof testAnswerSchema>;

/** The country code that is already printed in front of the number field of the test sheet. */
export const COUNTRY_CODE = '960';
export const COUNTRY_PREFIX = `+${COUNTRY_CODE}`;
/** A Maldives number has seven digits after the country code. */
export const NUMBER_DIGITS = 7;
export const TEST_MESSAGE_MAX = 500;

export const MESSAGE_NUMBER_INVALID = `Enter the ${NUMBER_DIGITS}-digit number that comes after ${COUNTRY_PREFIX}.`;
export const MESSAGE_TEXT_TOO_LONG = `The message can have at most ${TEST_MESSAGE_MAX} characters.`;

/**
 * The digits of what was typed after the prefix: spaces, dashes and a pasted "+960" or "960" in front are taken off, so
 * "700 0001", "700-0001" and "+960 700 0001" all give "7000001".
 */
export function localDigits(input: string): string {
  const digits = input.replace(/\D+/g, '');
  return digits.length === COUNTRY_CODE.length + NUMBER_DIGITS && digits.startsWith(COUNTRY_CODE)
    ? digits.slice(COUNTRY_CODE.length)
    : digits;
}

/** "+960 700 0001": how the number is shown in the confirmation. */
export function formatNumber(digits: string): string {
  return digits.length === NUMBER_DIGITS
    ? `${COUNTRY_PREFIX} ${digits.slice(0, 3)} ${digits.slice(3)}`
    : `${COUNTRY_PREFIX} ${digits}`.trim();
}

/** The two fields of the test sheet. The number is checked here so that a half-typed number never starts a real message. */
export const testMessageFormSchema = z.object({
  phone: z.string().refine((value) => localDigits(value).length === NUMBER_DIGITS, MESSAGE_NUMBER_INVALID),
  message: z.string().max(TEST_MESSAGE_MAX, MESSAGE_TEXT_TOO_LONG),
});
export type TestMessageFormValues = z.infer<typeof testMessageFormSchema>;

/**
 * The body of `POST .../whatsapp/test` for a message. The number goes out in international form with the plus; the text is
 * left out when it is empty (the server then uses its own short test sentence).
 */
export function testMessageBody(values: TestMessageFormValues): { kind: 'message'; phone_number: string; message?: string } {
  const text = values.message.trim();
  return {
    kind: 'message',
    phone_number: `${COUNTRY_PREFIX}${localDigits(values.phone)}`,
    ...(text === '' ? {} : { message: text }),
  };
}

// ---------------------------------------------------------------------------------------------------------
// The gateway form (SET-05)
// ---------------------------------------------------------------------------------------------------------

export const GATEWAY_KEY_MAX = 500;
export const MESSAGE_URL_REQUIRED = 'Enter the gateway address.';
export const MESSAGE_URL_SCHEME = 'The gateway address must start with http:// or https://.';
export const MESSAGE_INSTANCE_REQUIRED = 'Enter the instance name.';

/**
 * The three fields. The key is empty on open and stays empty unless the person types a new one: empty means "keep the saved
 * key". The address and the instance are required, because the server keeps what it has when one arrives empty and the form
 * would then show a value the person had just deleted.
 */
export const gatewayFormSchema = z.object({
  base_url: z
    .string()
    .trim()
    .min(1, MESSAGE_URL_REQUIRED)
    .max(255, 'The gateway address can have at most 255 characters.')
    .regex(/^https?:\/\/\S+$/i, MESSAGE_URL_SCHEME),
  instance: z.string().trim().min(1, MESSAGE_INSTANCE_REQUIRED).max(100, 'The instance name can have at most 100 characters.'),
  api_key: z.string().trim().max(GATEWAY_KEY_MAX, `The API key can have at most ${GATEWAY_KEY_MAX} characters.`),
});
export type GatewayFormValues = z.infer<typeof gatewayFormSchema>;

/** What the form starts from: the saved address and instance, and always an empty key. */
export function gatewayToForm(gateway: Gateway): GatewayFormValues {
  return { base_url: gateway.base_url, instance: gateway.instance, api_key: '' };
}

/** The body of `PUT .../evolution`: the key only when one was typed. The provider is never sent (the server refuses it). */
export function gatewayBody(values: GatewayFormValues): { base_url: string; instance: string; api_key?: string } {
  const key = values.api_key.trim();
  return {
    base_url: values.base_url.trim(),
    instance: values.instance.trim(),
    ...(key === '' ? {} : { api_key: key }),
  };
}

/** The placeholder of the key field: it tells the person that a key is saved without showing any of it. */
export const KEY_SAVED_PLACEHOLDER = 'Saved · type to replace';
export const KEY_EMPTY_PLACEHOLDER = 'Paste the API key';
