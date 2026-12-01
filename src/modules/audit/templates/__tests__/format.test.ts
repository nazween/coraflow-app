/**
 * The words of the templates list (acceptance 1 and 7): the line under a name, the last change, what a screen reader says, and the
 * search and the status filter.
 */
import type { Row } from '../../core/testing/fixtures';
import { defaultTemplates, rawTemplate } from '../../core/testing/fixtures';
import type { TemplateSummary } from '../../schemas';
import { TEMPLATE_FILTERS, filterTemplates, matchesTemplate, templateChanged, templateMeta, templateSpoken, templateStatusWord } from '../format';

const ZONE = 'Indian/Maldives';

/** A list row as the readers take it (the fixture is a loose row). */
const row = (over: Row = {}): TemplateSummary => rawTemplate(1, over) as unknown as TemplateSummary;
const fifth = (over: Row): TemplateSummary => rawTemplate(5, over) as unknown as TemplateSummary;

describe('a row of the list', () => {
  it('says the category, the sections and the questions on one line', () => {
    expect(templateMeta(row({ category: 'Operations', section_count: 3, question_count: 4 }))).toBe('Operations · 3 sections · 4 questions');
    expect(templateMeta(row({ category: null, section_count: 1, question_count: 1 }))).toBe('No category · 1 section · 1 question');
    expect(templateMeta(row({ category: '  ', section_count: 0, question_count: 0 }))).toBe('No category · 0 sections · 0 questions');
  });

  it('says when the template was last changed, in the resort time of the answer', () => {
    expect(templateChanged(row({ updated_at: '2026-11-20 09:30:00' }), ZONE)).toBe('Changed Fri 20 Nov, 09:30');
    expect(templateChanged(row({ updated_at: 'not a date' }), ZONE)).toBe('');
    expect(templateChanged(row({ updated_at: null }), ZONE)).toBe('');
  });

  it('says Published or Draft, as the website does, by the flag alone', () => {
    expect(templateStatusWord(row({ is_published: 1 }))).toBe('Published');
    expect(templateStatusWord(row({ is_published: 0 }))).toBe('Draft');
  });

  it('gives a screen reader the whole row in one sentence', () => {
    const template = row({ name: 'Pool safety check', category: 'Operations', is_published: 0, section_count: 3, question_count: 4, updated_at: '2026-11-20 09:30:00' });
    expect(templateSpoken(template, ZONE)).toBe('Pool safety check, Draft, Operations · 3 sections · 4 questions, Changed Fri 20 Nov, 09:30');
  });
});

describe('the search and the status filter', () => {
  const rows: TemplateSummary[] = [
    ...(defaultTemplates() as unknown as TemplateSummary[]),
    fifth({ name: 'Cold room log', description: 'Temperatures twice a day.', category: 'Kitchen', is_published: 0, section_count: 2, question_count: 6 }),
  ];

  it('has the three filters of the website', () => {
    expect(TEMPLATE_FILTERS.map((filter) => filter.label)).toEqual(['All', 'Published', 'Drafts']);
  });

  it('leaves every template in the server order with no search and All', () => {
    expect(filterTemplates(rows, '   ', 'all').map((entry) => entry.id)).toEqual([1, 2, 3, 4, 5]);
  });

  it('keeps the published ones, or the drafts', () => {
    expect(filterTemplates(rows, '', 'published').map((entry) => entry.id)).toEqual([1, 2, 3]);
    expect(filterTemplates(rows, '', 'draft').map((entry) => entry.id)).toEqual([4, 5]);
  });

  it('finds a word in the name, the description or the category, either way round in case, and both filters together', () => {
    expect(filterTemplates(rows, 'COLD', 'all').map((entry) => entry.id)).toEqual([5]);
    expect(filterTemplates(rows, 'twice', 'all').map((entry) => entry.id)).toEqual([5]);
    expect(filterTemplates(rows, 'kitchen', 'all').map((entry) => entry.id)).toEqual([5]);
    expect(filterTemplates(rows, 'cold', 'published')).toEqual([]);
    expect(filterTemplates(rows, 'checklist', 'draft').map((entry) => entry.name)).toEqual(['Draft checklist']);
    expect(matchesTemplate(rows[0] ?? row(), 'zzz', 'all')).toBe(false);
  });
});
