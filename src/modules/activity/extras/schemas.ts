/**
 * What the attendance and import endpoints answer, checked with zod before a screen sees it. Read tolerantly, as part 1 does:
 * a row the app cannot make sense of (no id, no employee) is left out of a list instead of failing the whole list.
 */
import { z } from 'zod';

import { ymd } from '@/features/datetime';

import type { Attendee, ImportFailure, ImportResult, Participant } from './types';

const optionalText = z.string().nullable().catch(null);

const attendeeSchema = z.object({
  id: z.coerce.number().int().positive(),
  name: z.string().catch(''),
  email: optionalText,
});

const participantSchema = z.object({
  id: z.coerce.number().int().positive(),
  employee: attendeeSchema,
  joined_at: z
    .string()
    .nullable()
    .catch(null)
    .transform((value) => (value && ymd(value) !== '' ? value : null)),
  marked_by: z.number().nullable().catch(null),
});

function blankToNull(value: string | null): string | null {
  return value === null || value.trim() === '' ? null : value.trim();
}

function attendeeOf(row: z.infer<typeof attendeeSchema>): Attendee {
  return { id: row.id, name: row.name.trim(), email: blankToNull(row.email) };
}

/** One participant from an answer, or null when it cannot be read. */
export function parseParticipant(data: unknown): Participant | null {
  const parsed = participantSchema.safeParse(data);
  if (!parsed.success) return null;
  const row = parsed.data;
  return { id: row.id, employee: attendeeOf(row.employee), joined_at: row.joined_at, marked_by: row.marked_by };
}

/** The participants of an answer that can be read, in the order sent. */
export function parseParticipants(data: unknown): Participant[] {
  if (!Array.isArray(data)) return [];
  const rows: Participant[] = [];
  for (const item of data) {
    const row = parseParticipant(item);
    if (row) rows.push(row);
  }
  return rows;
}

/** The people an attendee search found that can be read, in the order sent. */
export function parseAttendees(data: unknown): Attendee[] {
  if (!Array.isArray(data)) return [];
  const rows: Attendee[] = [];
  for (const item of data) {
    const parsed = attendeeSchema.safeParse(item);
    if (parsed.success) rows.push(attendeeOf(parsed.data));
  }
  return rows;
}

const failureSchema = z.object({
  row: z.coerce.number().int().min(0).catch(0),
  attribute: z.string().catch(''),
  errors: z
    .union([z.array(z.string()), z.string().transform((line) => [line])])
    .catch([])
    .transform((lines) => lines.map((line) => line.trim()).filter((line) => line !== '')),
});

/** The answer of an import, or null when it is not one. A failure the app cannot read still counts as a problem with the file. */
export function parseImportResult(data: unknown): ImportResult | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const body = data as { imported?: unknown; failures?: unknown };
  if (typeof body.imported !== 'boolean') return null;
  const failures: ImportFailure[] = [];
  if (Array.isArray(body.failures)) {
    for (const item of body.failures) {
      const parsed = failureSchema.safeParse(item);
      failures.push(parsed.success ? parsed.data : { row: 0, attribute: '', errors: [] });
    }
  }
  return { imported: body.imported && failures.length === 0, failures };
}
