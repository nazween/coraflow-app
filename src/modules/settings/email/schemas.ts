/**
 * The shapes of the Email authentication answers (wave-D.md section 5.8, rows SET-10 and SET-11), the body the app sends back
 * and the rules of the form.
 *
 * Rules that shape this file:
 *  - The password is write-only (decision D12). The answer has `password_configured` and nothing else about it, so no
 *    password can reach the screen. The form's password field is empty on open; empty on save means "keep the saved one", so
 *    the body builder leaves it out.
 *  - The rules of the form are the website's (and the server's): a host of letters, digits, dots and hyphens only (no protocol,
 *    no path), a port from 1 to 65535, encryption TLS, SSL or none, a valid from address and a from name. The server stays the
 *    authority and its own sentences are shown when it refuses a value.
 */
import { z } from 'zod';

const textOrEmpty = z.string().nullish().transform((value) => value ?? '');

export const ENCRYPTIONS = ['tls', 'ssl', 'none'] as const;
export type Encryption = (typeof ENCRYPTIONS)[number];

/** The port the portal uses until somebody sets one (the usual submission port). */
export const DEFAULT_PORT = 587;

/** The encryption as the server names it. An empty or unknown word is "none", as the website shows it. */
const encryption = z
  .string()
  .nullish()
  .transform((value): Encryption => {
    const word = (value ?? '').trim().toLowerCase();
    return (ENCRYPTIONS as readonly string[]).includes(word) ? (word as Encryption) : 'none';
  });

const port = z.preprocess(
  (value) => (value === null || value === undefined || value === '' ? DEFAULT_PORT : value),
  z.coerce.number().int().min(0).max(65535).catch(DEFAULT_PORT),
);

// ---------------------------------------------------------------------------------------------------------
// GET /admin/settings/email-authentication (SET-10)
// ---------------------------------------------------------------------------------------------------------

export const mailSettingsSchema = z.object({
  smtp_host: textOrEmpty,
  smtp_port: port,
  smtp_encryption: encryption,
  smtp_username: textOrEmpty,
  from_email: textOrEmpty,
  from_name: textOrEmpty,
  /** A password is saved. Never the password itself. */
  password_configured: z.boolean().default(false),
  /** Where the values come from: "database" (saved in the portal) or "environment" (the server's own file). */
  source: z.string().nullish().transform((value) => value ?? null),
});
export type MailSettings = z.infer<typeof mailSettingsSchema>;

// ---------------------------------------------------------------------------------------------------------
// POST .../test (SET-11)
// ---------------------------------------------------------------------------------------------------------

export const testAnswerSchema = z.object({ ok: z.boolean(), message: textOrEmpty });
export type TestAnswer = z.infer<typeof testAnswerSchema>;

// ---------------------------------------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------------------------------------

export const MESSAGE_HOST_REQUIRED = 'Enter the SMTP host.';
export const MESSAGE_HOST_SHAPE = 'Enter the SMTP host without a protocol or path.';
export const MESSAGE_PORT_REQUIRED = 'Enter the port.';
export const MESSAGE_PORT_RANGE = 'The port must be a number from 1 to 65535.';
export const MESSAGE_FROM_REQUIRED = 'Enter the from address.';
export const MESSAGE_FROM_INVALID = 'Enter a valid email address.';
export const MESSAGE_NAME_REQUIRED = 'Enter the from name.';
export const PASSWORD_MAX = 4096;

/** Shown in the password field when one is saved: it says so without showing any of it. */
export const PASSWORD_SAVED_PLACEHOLDER = 'Saved · type to replace';
export const PASSWORD_EMPTY_PLACEHOLDER = 'Enter the password';

export const mailFormSchema = z.object({
  smtp_host: z
    .string()
    .trim()
    .min(1, MESSAGE_HOST_REQUIRED)
    .max(253, 'The host can have at most 253 characters.')
    .regex(/^[A-Za-z0-9.-]+$/, MESSAGE_HOST_SHAPE),
  /** Typed as text, sent as a number. */
  smtp_port: z
    .string()
    .trim()
    .min(1, MESSAGE_PORT_REQUIRED)
    .refine((value) => /^\d{1,5}$/.test(value) && Number(value) >= 1 && Number(value) <= 65535, MESSAGE_PORT_RANGE),
  smtp_encryption: z.enum(ENCRYPTIONS),
  smtp_username: z.string().trim().max(255, 'The username can have at most 255 characters.'),
  /** Not trimmed: the server keeps a password exactly as typed. Empty means "keep the saved one". */
  smtp_password: z.string().max(PASSWORD_MAX, `The password can have at most ${PASSWORD_MAX} characters.`),
  from_email: z
    .string()
    .trim()
    .min(1, MESSAGE_FROM_REQUIRED)
    .max(255, 'The address can have at most 255 characters.')
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, MESSAGE_FROM_INVALID),
  from_name: z.string().trim().min(1, MESSAGE_NAME_REQUIRED).max(255, 'The name can have at most 255 characters.'),
});
export type MailFormValues = z.infer<typeof mailFormSchema>;

/** What the form starts from: the saved values, and always an empty password. */
export function mailToForm(settings: MailSettings): MailFormValues {
  return {
    smtp_host: settings.smtp_host,
    smtp_port: String(settings.smtp_port),
    smtp_encryption: settings.smtp_encryption,
    smtp_username: settings.smtp_username,
    smtp_password: '',
    from_email: settings.from_email,
    from_name: settings.from_name,
  };
}

export interface MailBody {
  smtp_host: string;
  smtp_port: number;
  smtp_encryption: Encryption;
  smtp_username: string;
  smtp_password?: string;
  from_email: string;
  from_name: string;
}

/** The body of `PUT /admin/settings/email-authentication`: the password only when one was typed. */
export function mailBody(values: MailFormValues): MailBody {
  return {
    smtp_host: values.smtp_host.trim(),
    smtp_port: Number(values.smtp_port.trim()),
    smtp_encryption: values.smtp_encryption,
    smtp_username: values.smtp_username.trim(),
    ...(values.smtp_password === '' ? {} : { smtp_password: values.smtp_password }),
    from_email: values.from_email.trim(),
    from_name: values.from_name.trim(),
  };
}
