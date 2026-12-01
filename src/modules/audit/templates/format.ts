/**
 * The words of the templates list (task C-APP-AUD-04): what a row says, and which templates the search and the status filter leave.
 * Pure: no React, so a test reads them without the app shell.
 */
import { auditDateTime, type LegacyZone } from '../dates';
import type { TemplateSummary } from '../schemas';

/** The website's three filters of the list (templates.blade.php lines 19-21): All, Published, Drafts. */
export const TEMPLATE_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'published', label: 'Published' },
  { value: 'draft', label: 'Drafts' },
] as const;

export type TemplateFilter = (typeof TEMPLATE_FILTERS)[number]['value'];

export function isTemplateFilter(value: unknown): value is TemplateFilter {
  return typeof value === 'string' && (TEMPLATE_FILTERS as readonly { value: string }[]).some((filter) => filter.value === value);
}

type Row = Pick<TemplateSummary, 'name' | 'description' | 'category' | 'is_published'>;

function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? '' : 's'}`;
}

/** "Operations · 3 sections · 4 questions"; a template without a category says so. */
export function templateMeta(template: Pick<TemplateSummary, 'category' | 'section_count' | 'question_count'>): string {
  const category = typeof template.category === 'string' && template.category.trim() !== '' ? template.category.trim() : 'No category';
  return [category, plural(template.section_count, 'section'), plural(template.question_count, 'question')].join(' · ');
}

/** "Changed Fri 20 Nov, 09:30" in the resort's time; "" when the date cannot be read. */
export function templateChanged(template: Pick<TemplateSummary, 'updated_at'>, zone?: LegacyZone): string {
  const when = auditDateTime(template.updated_at, zone);
  return when === '' ? '' : `Changed ${when}`;
}

/** The status word of a template. */
export function templateStatusWord(template: Pick<TemplateSummary, 'is_published'>): string {
  return template.is_published ? 'Published' : 'Draft';
}

/** What a screen reader says for one row: the name, the status, the counts and the last change, in one sentence. */
export function templateSpoken(template: Row & Pick<TemplateSummary, 'section_count' | 'question_count' | 'updated_at'>, zone?: LegacyZone): string {
  return [template.name, templateStatusWord(template), templateMeta(template), templateChanged(template, zone)].filter((part) => part !== '').join(', ');
}

/** Whether a template passes the search (its name, its description or its category) and the status filter. */
export function matchesTemplate<T extends Row>(template: T, query: string, filter: TemplateFilter): boolean {
  if (filter === 'published' && !template.is_published) return false;
  if (filter === 'draft' && template.is_published) return false;
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  return [template.name, template.description, template.category].some((value) => typeof value === 'string' && value.toLowerCase().includes(needle));
}

/** The templates that pass, in the server's order (newest change first). */
export function filterTemplates<T extends Row>(templates: readonly T[], query: string, filter: TemplateFilter): T[] {
  return templates.filter((template) => matchesTemplate(template, query, filter));
}
