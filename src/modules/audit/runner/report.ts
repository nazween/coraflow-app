/**
 * What the report of an inspection shows, and the words of the e-mail that sends it (task C-APP-AUD-02; acceptance 10).
 * Pure. The shapes are the website's report page (public/audit/js/inspection-report.js) and its download.
 *
 * The report is built from `get_inspection`, as the website's report page does: `client_report` is a diagnostic the website's
 * runner sends when answer saves failed (it answers `{}`), not the report (audit.md note 1).
 */
import { auditDateTime, auditYmd, toAuditDateTime } from '../dates';
import type { Inspection } from '../schemas';
import type { QuestionRow } from './questions';
import { splitRecipients, type EmailTemplate } from './schemas';

/** An action linked to a question, as `get_inspection` lists it. */
type ActionRow = Inspection['actions'][number];

/** A question the report flags: its answer is flagged, or is a No. */
export interface FlaggedItem {
  section: string;
  question: QuestionRow;
  /** The corrective action linked to the question (by the question's id, as the website stores it), if there is one. */
  action: ActionRow | null;
}

export const NO_ANSWER_TYPES: readonly string[] = ['section_header', 'instruction'];

/** The clock, read only when words are worked out for this moment (never while a screen renders on its own). */
function clock(): number {
  return Date.now();
}

/** The flagged items of an inspection, in the template's order. */
export function flaggedOf(inspection: Inspection): FlaggedItem[] {
  const items: FlaggedItem[] = [];
  for (const section of inspection.sections) {
    for (const question of section.questions) {
      if (NO_ANSWER_TYPES.includes(question.type)) continue;
      if (!question.is_flagged && question.answer_value !== 'No') continue;
      items.push({ section: section.name, question, action: inspection.actions.find((action) => action.answer_id === question.id) ?? null });
    }
  }
  return items;
}

/** How many snagging items an inspection of the Snagging template recorded (the website counts them for its header). */
export function snaggingCount(inspection: Inspection): number | null {
  if (inspection.template_name !== 'Snagging') return null;
  let count = 0;
  for (const section of inspection.sections) {
    for (const question of section.questions) {
      if (question.type !== 'snagging' || !question.answer_value) continue;
      try {
        const items: unknown = JSON.parse(question.answer_value);
        if (Array.isArray(items)) count += items.length;
      } catch {
        // Not a list: nothing to count.
      }
    }
  }
  return count;
}

/** Day, month and year in Maldives time of a website date, or of now when there is none. */
export function dayParts(dateText: string | null, now: number): { y: string; m: string; d: string } {
  const text = dateText !== null && dateText !== '' ? auditYmd(dateText) : toAuditDateTime(now).slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  return { y: match?.[1] ?? '1970', m: match?.[2] ?? '01', d: match?.[3] ?? '01' };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** "22.11.2026", the website's date for its PDF file name. */
export function dayShort(parts: { d: string; m: string; y: string }): string {
  return `${parts.d}.${parts.m}.${parts.y}`;
}

/** "22 Nov 2026", the website's long date for its e-mail. */
export function dayLong(parts: { d: string; m: string; y: string }): string {
  return `${parts.d} ${MONTHS[Number(parts.m) - 1] ?? parts.m} ${parts.y}`;
}

/** The name of the PDF file, as the website builds it for its download: the title made safe, then the completion date. */
export function pdfFileName(title: string, dateText: string | null, now?: number): string {
  const safe = title.replace(/[^a-zA-Z0-9_ -]/g, '_');
  return `${safe}_${dayShort(dayParts(dateText, now ?? clock()))}.pdf`;
}

/** What the website's placeholders of a saved e-mail template stand for. */
export interface Placeholders {
  inspection_title: string;
  inspector_name: string;
  location: string;
  score: string;
  date: string;
  completed_at: string;
}

export function replacePlaceholders(text: string, values: Placeholders): string {
  return text
    .replace(/\{inspection_title\}/g, values.inspection_title)
    .replace(/\{inspector_name\}/g, values.inspector_name)
    .replace(/\{location\}/g, values.location)
    .replace(/\{score\}/g, values.score)
    .replace(/\{date\}/g, values.date)
    .replace(/\{completed_at\}/g, values.completed_at);
}

export interface EmailDefaults {
  to: string[];
  subject: string;
  message: string;
}

/**
 * Who the report goes to and what the e-mail says, as the website's dialog offers them: the template's saved e-mail template
 * when it has one (recipients, subject and text with the placeholders filled in), else the website's own subject and text.
 */
export function emailDefaults(inspection: Inspection, saved: EmailTemplate | null, now?: number): EmailDefaults {
  const title = inspection.title.trim() !== '' ? inspection.title : (inspection.template_name ?? 'Inspection Report');
  const inspector = inspection.inspector_name ?? 'the inspector';
  const location = inspection.location_name ?? '';
  const parts = dayParts(inspection.completed_at, now ?? clock());
  const values: Placeholders = {
    inspection_title: title,
    inspector_name: inspector,
    location,
    score: inspection.score !== null ? `${String(Math.round(inspection.score))}%` : 'N/A',
    date: dayLong(parts),
    completed_at: inspection.completed_at ? auditDateTime(inspection.completed_at) : dayLong(parts),
  };
  if (saved) {
    return {
      to: splitRecipients(saved.recipients ?? ''),
      subject: replacePlaceholders(saved.subject ?? '{inspection_title} — {date}', values),
      message: replacePlaceholders(saved.body ?? '', values),
    };
  }
  return {
    to: [],
    subject: `${title} — ${values.date}`,
    message:
      `Please find attached the inspection report for ${values.date}.\n\n` +
      `Inspection: ${title}\n` +
      `Inspector: ${inspector}\n` +
      (location !== '' ? `Location: ${location}\n` : '') +
      `Score: ${values.score}`,
  };
}
