/**
 * What `get_template` answers, checked with zod before a screen sees it (task C-APP-AUD-04). The template list (`get_templates`) is read
 * with the core's `TemplateSummary` (../schemas).
 *
 * As everywhere in the module, the answer keeps the website's keys and value shapes: a DECIMAL arrives as a number or as text and a flag
 * as 0 or 1. The schema is lenient about extra keys and strict about the ones a screen uses: a template without its `id` is not a
 * template. The sections and their questions are kept as the website's rows here; `builder/payload` turns them into the editing state.
 */
import { z } from 'zod';

import { toFlag, toId, toNumber } from '../schemas';

const count = z.unknown().optional().transform((value) => toNumber(value) ?? 0);
const id = z.unknown().optional().transform(toId);
const flag = z.unknown().optional().transform(toFlag);
const text = z.unknown().optional().transform((value) => (typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value)));
const maybeText = z.unknown().optional().transform((value) => (typeof value === 'string' && value !== '' ? value : null));

/** A list of rows: anything that is not an object is left out. */
const rows = z.unknown().optional().transform((value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null && !Array.isArray(row)) : [],
);

const sectionRow = z.looseObject({ id, questions: rows });

/** One section as the website answers it: its columns, and its questions as loose rows. */
export type TemplateSectionRow = z.output<typeof sectionRow>;

const templateDetailSchema = z.looseObject({
  id,
  name: text,
  description: maybeText,
  category: maybeText,
  icon_color: maybeText,
  created_by: id,
  is_published: flag,
  is_archived: flag,
  version: count,
  scoring_enabled: flag,
  auto_fail_enabled: flag,
  created_at: maybeText,
  updated_at: maybeText,
  sections: rows.transform((value) => value.map((row) => sectionRow.parse(row))),
});

/** One template of get_template: its columns, and `sections` with each section's `questions`, in the website's order. */
export type TemplateDetail = z.output<typeof templateDetailSchema> & { id: number };

/** Reads the `template` of a get_template answer. Null when it has no id. */
export function parseTemplateDetail(raw: unknown): TemplateDetail | null {
  const parsed = templateDetailSchema.safeParse(raw);
  return parsed.success && parsed.data.id !== null ? (parsed.data as TemplateDetail) : null;
}

/** How many questions a template has, over every section. The builder's state has the same nesting. */
export function questionCount(template: { sections: readonly { questions: readonly unknown[] }[] }): number {
  return template.sections.reduce((total, section) => total + section.questions.length, 0);
}
