/**
 * The answers the runner and the report read beyond what the core's schemas already check (task C-APP-AUD-02), and the form
 * of "Send report by e-mail". Lenient like the core's: a text, number or flag the app cannot read becomes the plainest value.
 *
 * Field names and shapes are the website's (portal docs/coraflow-native/api-v1/audit.md and audit-files.md):
 *
 *   GET  /audit/inspections/{id}/access   {editable: bool}                         (no meta)
 *   send_inspection_report                {token, sent_to}; a replay: data null with meta {replayed, refetch}
 *   inspection_report_status              {state: {status, stage, percent, message, sent_to}}
 *   get_email_templates                   {templates: [{id, template_id, name, recipients, subject, body}]}
 */
import { z } from 'zod';

import { toFlag, toId, toNumber } from '../schemas';

// ---------------------------------------------------------------------------------------------------------
// Readers for loose values
// ---------------------------------------------------------------------------------------------------------

const num = z.unknown().optional().transform(toNumber);
const id = z.unknown().optional().transform(toId);
const text = z.unknown().optional().transform((value) => (typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value)));
const maybeText = z.unknown().optional().transform((value) => (typeof value === 'string' && value !== '' ? value : null));

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

// ---------------------------------------------------------------------------------------------------------
// The access answer
// ---------------------------------------------------------------------------------------------------------

export interface InspectionAccess {
  editable: boolean;
}

/**
 * `{editable}` of `GET /audit/inspections/{id}/access`, or null when the answer says nothing. Null is not "false": the
 * runner treats it as "no answer known", like a phone that is offline and has none cached.
 */
export function parseInspectionAccess(raw: unknown): InspectionAccess | null {
  const answer = object(raw);
  if (!answer || typeof answer.editable !== 'boolean' && ![0, 1, '0', '1', 'true', 'false'].includes(answer.editable as never)) return null;
  return { editable: toFlag(answer.editable) };
}

// ---------------------------------------------------------------------------------------------------------
// Sending the report
// ---------------------------------------------------------------------------------------------------------

export interface SentReport {
  /** What `inspection_report_status` reads. Null after a replay: the e-mail was not sent twice and there is nothing to ask. */
  token: string | null;
  /** How many addresses the report goes to. */
  sent_to: number | null;
  /** True when the server answered a replay of an earlier send (same Idempotency-Key): "queued, progress unknown". */
  replayed: boolean;
}

/** `data` of `send_inspection_report`; `null` is the replay answer. */
export function parseSentReport(raw: unknown): SentReport {
  const answer = object(raw);
  return {
    token: typeof answer?.token === 'string' && answer.token !== '' ? answer.token : null,
    sent_to: answer ? toNumber(answer.sent_to) : null,
    replayed: raw === null,
  };
}

const reportStateSchema = z.looseObject({
  status: text,
  stage: maybeText,
  percent: num,
  message: maybeText,
  sent_to: num,
});

export type ReportStatus = z.output<typeof reportStateSchema>;

/** `state` of `inspection_report_status`, or null when the answer holds no state. */
export function parseReportStatus(raw: unknown): ReportStatus | null {
  const state = object(object(raw)?.state);
  if (!state) return null;
  return reportStateSchema.parse(state);
}

const emailTemplateSchema = z.looseObject({
  id,
  template_id: id,
  name: text,
  recipients: maybeText,
  subject: maybeText,
  body: maybeText,
});

/** One saved e-mail template of an inspection template: who gets the report, with which subject and text. */
export type EmailTemplate = z.output<typeof emailTemplateSchema> & { id: number };

/** `data` of `get_email_templates`; a row without an id is dropped. */
export function parseEmailTemplates(raw: unknown): EmailTemplate[] {
  const list = object(raw)?.templates;
  const rows: EmailTemplate[] = [];
  for (const item of Array.isArray(list) ? list : []) {
    const parsed = emailTemplateSchema.safeParse(item);
    if (parsed.success && parsed.data.id !== null) rows.push(parsed.data as EmailTemplate);
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------------------
// The form "Send report by e-mail"
// ---------------------------------------------------------------------------------------------------------

/** The website's own check of an address (inspection-report.js, `erAddTag`). */
export const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const NO_RECIPIENT_MESSAGE = 'Add at least one recipient.';
export const BAD_ADDRESS_MESSAGE = 'Enter e-mail addresses like name@example.test, separated by commas.';
export const NO_SUBJECT_MESSAGE = 'Add a subject.';

/** The addresses of the "To" field: split by comma (a semicolon too), trimmed, without doubles or blanks. */
export function splitRecipients(text: string): string[] {
  const found: string[] = [];
  for (const part of text.split(/[,;]+/)) {
    const address = part.trim();
    if (address !== '' && !found.includes(address)) found.push(address);
  }
  return found;
}

export const sendReportSchema = z.object({
  to: z.string().superRefine((value, context) => {
    const list = splitRecipients(value);
    if (list.length === 0) context.addIssue({ code: 'custom', message: NO_RECIPIENT_MESSAGE });
    else if (list.some((address) => !ADDRESS.test(address))) context.addIssue({ code: 'custom', message: BAD_ADDRESS_MESSAGE });
  }),
  subject: z.string().trim().min(1, NO_SUBJECT_MESSAGE),
  message: z.string(),
});

export type SendReportForm = z.infer<typeof sendReportSchema>;
