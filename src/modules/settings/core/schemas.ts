/**
 * The shapes of the Settings answers (wave-D.md section 5.8, D-BE-09 reference admin_settings.md), the bodies the app
 * sends back, and the rules of the two forms (Security and Branding).
 *
 * Rules that shape this file:
 *  - No answer holds a key, token or password (decision D12). The only secret field is the scraper's Google API key, and
 *    its answer is `value: null` with `configured`; nothing here has a place to keep one.
 *  - A save that replaces a set of switches or fields sends every one of them. A partial body is a 422 on the server, and the
 *    builders below take the whole block plus the one change, so they cannot make one. The mobile menu and the scraper are
 *    the opposite on purpose: they send only the key that changed.
 *  - The ranges of the two forms are the website's own; the server stays the authority and its sentences are shown when it
 *    refuses a value.
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------------------------------------

/** A whole number from the server. A number sent as text ("12") is accepted too. */
const count = z.coerce.number().int().min(0);

const textOrNull = z.string().nullish().transform((value) => value ?? null);

const idOrNull = z.number().nullish().transform((value) => value ?? null);

// ---------------------------------------------------------------------------------------------------------
// GET /admin/settings (the top list)
// ---------------------------------------------------------------------------------------------------------

export const overviewSchema = z.object({
  general: z.object({ departments: count }),
  calendar: z.object({ shown: count, total: count }),
  branding: z.object({ default_pagination: count, city_ledger_credit_limit: count }),
  notifications: z.object({ email_enabled: z.boolean(), whatsapp_enabled: z.boolean() }),
  email_authentication: z.object({ visible: z.boolean(), host: textOrNull, encryption: textOrNull }),
  feed: z.object({ enabled_sources: z.array(z.string()) }),
  scraper: z.object({ sources_enabled: count, last_run: textOrNull }),
  permissions: z.object({ people: count }),
  security: z.object({ session_timeout: count, otp_expiry_minutes: count }),
  gate_pass: z.object({
    purchasing: count,
    finance: count,
    purchasing_uses_default: z.boolean().default(false),
    finance_uses_default: z.boolean().default(false),
  }),
  mobile_menu: z.object({ shown: count, total: count }),
});
export type Overview = z.infer<typeof overviewSchema>;

// ---------------------------------------------------------------------------------------------------------
// WhatsApp state (GET /admin/notification-settings/whatsapp), only what the top list's capsule needs
// ---------------------------------------------------------------------------------------------------------

export const whatsappStatusSchema = z.object({
  enabled: z.boolean().default(false),
  connected: z.boolean().default(false),
  state: z.string().default('unknown'),
  message: textOrNull,
  checked_at: textOrNull,
});
export type WhatsAppStatus = z.infer<typeof whatsappStatusSchema>;

// ---------------------------------------------------------------------------------------------------------
// Calendar (SET-20)
// ---------------------------------------------------------------------------------------------------------

export const CALENDAR_KEYS = ['show_holidays', 'show_birthdays', 'show_trips', 'show_events', 'show_activities'] as const;
export type CalendarKey = (typeof CALENDAR_KEYS)[number];

export const calendarSchema = z.object({
  show_holidays: z.boolean(),
  show_birthdays: z.boolean(),
  show_trips: z.boolean(),
  show_events: z.boolean(),
  show_activities: z.boolean(),
});
export type Calendar = z.infer<typeof calendarSchema>;

/** The body of `PUT /admin/settings/calendar`: all five switches, the current ones with the one change put in. */
export function calendarBody(current: Calendar, change: Partial<Calendar> = {}): Calendar {
  return {
    show_holidays: change.show_holidays ?? current.show_holidays,
    show_birthdays: change.show_birthdays ?? current.show_birthdays,
    show_trips: change.show_trips ?? current.show_trips,
    show_events: change.show_events ?? current.show_events,
    show_activities: change.show_activities ?? current.show_activities,
  };
}

/** How many of the five are on. */
export function calendarShown(values: Calendar): number {
  return CALENDAR_KEYS.filter((key) => values[key]).length;
}

// ---------------------------------------------------------------------------------------------------------
// Whole-number fields of the two forms
// ---------------------------------------------------------------------------------------------------------

export interface NumberRule {
  min: number;
  max: number;
}

/** "Enter a whole number from 5 to 1440." */
export function rangeSentence(rule: NumberRule): string {
  return `Enter a whole number from ${rule.min} to ${rule.max}.`;
}

/** What a form field holds while it is being typed: text. It is checked here and turned into a number on save. */
export function wholeNumberText(rule: NumberRule) {
  return z
    .string()
    .trim()
    .refine((text) => /^\d{1,9}$/.test(text) && Number(text) >= rule.min && Number(text) <= rule.max, rangeSentence(rule));
}

// ---------------------------------------------------------------------------------------------------------
// Security (SET-21)
// ---------------------------------------------------------------------------------------------------------

/** The eight numeric fields of the Security form and the ranges of the website's `saveSecurity`. */
export const SECURITY_RULES = {
  session_timeout: { min: 5, max: 1440 },
  otp_expiry_minutes: { min: 1, max: 60 },
  otp_max_attempts: { min: 1, max: 10 },
  max_job_applications_hour: { min: 1, max: 100 },
  profile_photo_max_kb: { min: 512, max: 20480 },
  cv_upload_max_kb: { min: 512, max: 20480 },
  cache_ttl_seconds: { min: 30, max: 3600 },
  exitpass_lead_hours: { min: 1, max: 72 },
} as const satisfies Record<string, NumberRule>;
export type SecurityNumberKey = keyof typeof SECURITY_RULES;
export const SECURITY_NUMBER_KEYS = Object.keys(SECURITY_RULES) as SecurityNumberKey[];

export const securitySchema = z.object({
  session_timeout: z.coerce.number().int(),
  otp_expiry_minutes: z.coerce.number().int(),
  otp_max_attempts: z.coerce.number().int(),
  max_job_applications_hour: z.coerce.number().int(),
  profile_photo_max_kb: z.coerce.number().int(),
  cv_upload_max_kb: z.coerce.number().int(),
  cache_ttl_seconds: z.coerce.number().int(),
  exitpass_lead_time_enabled: z.boolean(),
  exitpass_lead_hours: z.coerce.number().int(),
});
export type Security = z.infer<typeof securitySchema>;

export type SecurityFormValues = Record<SecurityNumberKey, string> & { exitpass_lead_time_enabled: boolean };

export const securityFormSchema = z.object({
  session_timeout: wholeNumberText(SECURITY_RULES.session_timeout),
  otp_expiry_minutes: wholeNumberText(SECURITY_RULES.otp_expiry_minutes),
  otp_max_attempts: wholeNumberText(SECURITY_RULES.otp_max_attempts),
  max_job_applications_hour: wholeNumberText(SECURITY_RULES.max_job_applications_hour),
  profile_photo_max_kb: wholeNumberText(SECURITY_RULES.profile_photo_max_kb),
  cv_upload_max_kb: wholeNumberText(SECURITY_RULES.cv_upload_max_kb),
  cache_ttl_seconds: wholeNumberText(SECURITY_RULES.cache_ttl_seconds),
  exitpass_lead_time_enabled: z.boolean(),
  exitpass_lead_hours: wholeNumberText(SECURITY_RULES.exitpass_lead_hours),
});

export function securityToForm(values: Security): SecurityFormValues {
  const out = { exitpass_lead_time_enabled: values.exitpass_lead_time_enabled } as SecurityFormValues;
  for (const key of SECURITY_NUMBER_KEYS) out[key] = String(values[key]);
  return out;
}

/** The body of `PUT /admin/settings/security`: all nine fields, numbers as numbers. */
export function securityBody(values: SecurityFormValues): Security {
  const body = { exitpass_lead_time_enabled: values.exitpass_lead_time_enabled } as Security;
  for (const key of SECURITY_NUMBER_KEYS) body[key] = Number(values[key].trim());
  return body;
}

// ---------------------------------------------------------------------------------------------------------
// Branding (SET-23)
// ---------------------------------------------------------------------------------------------------------

/** The eight numeric fields of the Branding form and their ranges. */
export const BRANDING_RULES = {
  default_pagination: { min: 5, max: 100 },
  service_charge_months: { min: 1, max: 36 },
  city_ledger_credit_limit: { min: 0, max: 50000 },
  city_ledger_tx_limit: { min: 10, max: 500 },
  buggy_notes_max_length: { min: 100, max: 10000 },
  calendar_items_per_page: { min: 10, max: 100 },
  activity_title_max_length: { min: 50, max: 500 },
  feed_youtube_url_max: { min: 100, max: 2000 },
} as const satisfies Record<string, NumberRule>;
export type BrandingNumberKey = keyof typeof BRANDING_RULES;
export const BRANDING_NUMBER_KEYS = Object.keys(BRANDING_RULES) as BrandingNumberKey[];

/** The longest list of recipient names the server takes. */
export const RECIPIENTS_MAX = 500;
export const MESSAGE_RECIPIENTS_REQUIRED = 'Enter at least one name. Executive Office approvals go to the names you list.';
export const MESSAGE_RECIPIENTS_TOO_LONG = `Use at most ${RECIPIENTS_MAX} characters.`;

export const brandingSchema = z.object({
  default_pagination: z.coerce.number().int(),
  service_charge_months: z.coerce.number().int(),
  city_ledger_credit_limit: z.coerce.number().int(),
  city_ledger_tx_limit: z.coerce.number().int(),
  buggy_notes_max_length: z.coerce.number().int(),
  calendar_items_per_page: z.coerce.number().int(),
  activity_title_max_length: z.coerce.number().int(),
  feed_youtube_url_max: z.coerce.number().int(),
  exitpass_whatsapp_poll: z.boolean(),
  exitpass_exec_recipients: z.string().nullish().transform((value) => value ?? ''),
});
export type Branding = z.infer<typeof brandingSchema>;

export type BrandingFormValues = Record<BrandingNumberKey, string> & {
  exitpass_whatsapp_poll: boolean;
  exitpass_exec_recipients: string;
};

export const brandingFormSchema = z.object({
  default_pagination: wholeNumberText(BRANDING_RULES.default_pagination),
  service_charge_months: wholeNumberText(BRANDING_RULES.service_charge_months),
  city_ledger_credit_limit: wholeNumberText(BRANDING_RULES.city_ledger_credit_limit),
  city_ledger_tx_limit: wholeNumberText(BRANDING_RULES.city_ledger_tx_limit),
  buggy_notes_max_length: wholeNumberText(BRANDING_RULES.buggy_notes_max_length),
  calendar_items_per_page: wholeNumberText(BRANDING_RULES.calendar_items_per_page),
  activity_title_max_length: wholeNumberText(BRANDING_RULES.activity_title_max_length),
  feed_youtube_url_max: wholeNumberText(BRANDING_RULES.feed_youtube_url_max),
  exitpass_whatsapp_poll: z.boolean(),
  exitpass_exec_recipients: z.string().trim().min(1, MESSAGE_RECIPIENTS_REQUIRED).max(RECIPIENTS_MAX, MESSAGE_RECIPIENTS_TOO_LONG),
});

export function brandingToForm(values: Branding): BrandingFormValues {
  const out = {
    exitpass_whatsapp_poll: values.exitpass_whatsapp_poll,
    exitpass_exec_recipients: values.exitpass_exec_recipients,
  } as BrandingFormValues;
  for (const key of BRANDING_NUMBER_KEYS) out[key] = String(values[key]);
  return out;
}

/** The body of `PUT /admin/settings/branding`: all ten fields. There is no Google Reviews token here (decision D13). */
export function brandingBody(values: BrandingFormValues): Branding {
  const body = {
    exitpass_whatsapp_poll: values.exitpass_whatsapp_poll,
    exitpass_exec_recipients: values.exitpass_exec_recipients.trim(),
  } as Branding;
  for (const key of BRANDING_NUMBER_KEYS) body[key] = Number(values[key].trim());
  return body;
}

// ---------------------------------------------------------------------------------------------------------
// Gate pass flow (SET-22)
// ---------------------------------------------------------------------------------------------------------

/**
 * One person on an approver list. `known` is false for a stored staff ID that matches nobody: only the ID is then known,
 * and the screen shows it so that the Admin can remove it.
 */
export const approverSchema = z.object({
  id: idOrNull,
  staff_id: z.string(),
  name: textOrNull,
  department: textOrNull,
  position: textOrNull,
  avatar_url: textOrNull,
  known: z.boolean().default(true),
});
export type Approver = z.infer<typeof approverSchema>;

export const gatePassSchema = z.object({
  purchasing_approvers: z.array(approverSchema),
  finance_approvers: z.array(approverSchema),
  purchasing_uses_default: z.boolean().default(false),
  finance_uses_default: z.boolean().default(false),
});
export type GatePass = z.infer<typeof gatePassSchema>;

export const approverSearchSchema = z.array(approverSchema);

export type ApproverGroup = 'purchasing' | 'finance';

export interface ApproverDraft {
  purchasing: Approver[];
  finance: Approver[];
}

/** The body of `PUT /admin/settings/gate-pass`: both lists of staff IDs, in the order shown. */
export function gatePassBody(draft: ApproverDraft): { purchasing_approvers: string[]; finance_approvers: string[] } {
  return {
    purchasing_approvers: draft.purchasing.map((person) => person.staff_id),
    finance_approvers: draft.finance.map((person) => person.staff_id),
  };
}

/** The shortest search the server answers (a shorter one is a 422). */
export const APPROVER_SEARCH_MIN = 2;

// ---------------------------------------------------------------------------------------------------------
// Mobile menu (SET-24)
// ---------------------------------------------------------------------------------------------------------

export const MENU_SECTIONS = ['everyone', 'managers', 'admin'] as const;
export type MenuSection = (typeof MENU_SECTIONS)[number];

export const menuItemSchema = z.object({
  key: z.string(),
  label: z.string(),
  description: z.string().nullish().transform((value) => value ?? ''),
  // A section this app does not know yet shows with the first group rather than breaking the screen.
  section: z.enum(MENU_SECTIONS).catch('everyone'),
  enabled: z.boolean(),
});
export type MenuItem = z.infer<typeof menuItemSchema>;

export const mobileMenuSchema = z.object({
  items: z.array(menuItemSchema),
  shown: count,
  total: count,
});
export type MobileMenu = z.infer<typeof mobileMenuSchema>;

/** The menu with one switch put as asked and the count worked out again. Nothing else changes. */
export function withMenuItem(menu: MobileMenu, key: string, enabled: boolean): MobileMenu {
  const items = menu.items.map((item) => (item.key === key ? { ...item, enabled } : item));
  return { ...menu, items, shown: items.filter((item) => item.enabled).length };
}

// ---------------------------------------------------------------------------------------------------------
// Scraper (SET-25)
// ---------------------------------------------------------------------------------------------------------

export const scraperFieldSchema = z.object({
  key: z.string(),
  label: z.string(),
  secret: z.boolean().default(false),
  value: textOrNull,
  configured: z.boolean().default(false),
});
export type ScraperField = z.infer<typeof scraperFieldSchema>;

export const scraperSourceSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.string().nullish().transform((value) => value ?? ''),
  enabled: z.boolean(),
  fields: z.array(scraperFieldSchema),
});
export type ScraperSource = z.infer<typeof scraperSourceSchema>;

const counterOrNull = z.coerce.number().int().min(0).nullish().transform((value) => value ?? null);

export const scraperSchema = z.object({
  sources: z.array(scraperSourceSchema),
  sources_enabled: count,
  last_run: textOrNull,
  last_result: z
    .object({ imported: counterOrNull, updated: counterOrNull, errors: counterOrNull, ran_at: textOrNull })
    .nullish()
    .transform((value) => value ?? null),
  run_url: textOrNull,
});
export type Scraper = z.infer<typeof scraperSchema>;

/**
 * The checks of the scraper's text fields, by field key (the ones the scraper classes read). The server checks again; these
 * only save a trip for an obvious slip.
 */
const SAFE_ID = /^[A-Za-z0-9._-]+$/;
export const SCRAPER_FIELD_RULES: Record<string, { test: (text: string) => boolean; message: string }> = {
  hotel_id: { test: (t) => t.length <= 64 && SAFE_ID.test(t), message: 'Use letters, digits, dots, dashes and underscores (up to 64).' },
  hotel_pagename: { test: (t) => t.length <= 200 && SAFE_ID.test(t), message: 'Use letters, digits, dots, dashes and underscores (up to 200).' },
  hotel_cc: { test: (t) => /^[A-Za-z]{2}$/.test(t), message: 'Use the two-letter country code.' },
  property_id: { test: (t) => /^\d{1,12}$/.test(t), message: 'Use digits only (up to 12).' },
  hotel_url: { test: (t) => t.length <= 500 && /^https?:\/\/\S+$/i.test(t), message: 'Enter a web address that starts with http:// or https://.' },
  api_key: { test: (t) => t.length <= 255 && /^[\x21-\x7e]+$/.test(t), message: 'Use up to 255 letters, digits or symbols, with no spaces.' },
  place_id: { test: (t) => t.length <= 200 && /^[A-Za-z0-9_-]+$/.test(t), message: 'Use letters, digits, dashes and underscores (up to 200).' },
};

/** The message for a scraper field's text, or null when it is fine. An empty text is the caller's business. */
export function scraperFieldProblem(key: string, text: string): string | null {
  const rule = SCRAPER_FIELD_RULES[key];
  if (!rule) return null;
  return rule.test(text) ? null : rule.message;
}
