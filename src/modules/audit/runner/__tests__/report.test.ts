/**
 * report.ts: what the report lists and the words of its e-mail (acceptance 10), from made-up rows shaped as get_inspection
 * and get_email_templates answer them.
 */
import { parseInspection } from '../../schemas';
import type { EmailTemplate } from '../schemas';
import { INSPECTION_ID, rawCompletedInspection, rawRunnerInspection } from '../testing/fixtures';
import { dayLong, dayParts, emailDefaults, flaggedOf, pdfFileName, replacePlaceholders, snaggingCount } from '../report';

/** Noon in the Maldives on the day after the inspection. */
const NOW = Date.parse('2026-11-25T12:00:00+05:00');

function completed(): NonNullable<ReturnType<typeof parseInspection>> {
  const parsed = parseInspection(rawCompletedInspection());
  if (!parsed) throw new Error('not an inspection');
  return parsed;
}

describe('the flagged items', () => {
  it('are the questions whose answer is flagged or is a No, each with the action linked to it', () => {
    const items = flaggedOf(completed());
    expect(items.map((item) => item.question.id)).toEqual([102]);
    expect(items[0]?.section).toBe('Arrival');
    expect(items[0]?.action?.title).toBe('Tighten the rail');
    // A question with no answer is never flagged, nor is the header or the instruction.
    expect(items.some((item) => item.question.id === 101 || item.question.id === 115)).toBe(false);
  });

  it('have no action when none was created', () => {
    const inspection = completed();
    expect(flaggedOf({ ...inspection, actions: [] })[0]?.action).toBeNull();
  });
});

describe('the header of the report', () => {
  it('counts the snagging items of the Snagging template, and of no other template', () => {
    expect(snaggingCount(completed())).toBeNull();
    const base = rawRunnerInspection({ template_name: 'Snagging' });
    const sections = (base.sections as Record<string, unknown>[]).map((section) => ({
      ...section,
      questions: (section.questions as Record<string, unknown>[]).map((question) =>
        question.id === 112 ? { ...question, answer_value: JSON.stringify([{ text: 'Crack', flagged: false }, { text: 'Stain', flagged: true }]) } : question,
      ),
    }));
    const snagging = parseInspection({ ...base, sections });
    expect(snagging && snaggingCount(snagging)).toBe(2);
  });
});

describe('the PDF file name', () => {
  it('is the website\'s: the title made safe, then the completion date', () => {
    expect(pdfFileName('Test template - 24 Nov 2026', '2026-11-24 10:15:00', NOW)).toBe('Test template - 24 Nov 2026_24.11.2026.pdf');
    expect(pdfFileName('Villa: 101?', '2026-11-05 09:00:00', NOW)).toBe('Villa_ 101__05.11.2026.pdf');
  });

  it('uses today\'s date in the Maldives for an inspection still in progress', () => {
    // 07:30 UTC on the 25th is already 12:30 in the Maldives.
    expect(pdfFileName('Test', null, Date.parse('2026-11-25T07:30:00Z'))).toBe('Test_25.11.2026.pdf');
    expect(dayParts(null, NOW)).toEqual({ y: '2026', m: '11', d: '25' });
    // As the website writes it, with a two-digit day.
    expect(dayLong(dayParts('2026-11-04 10:15:00', NOW))).toBe('04 Nov 2026');
  });
});

describe('the e-mail', () => {
  const saved: EmailTemplate = { id: 3, template_id: 1, name: 'Weekly', recipients: 'quality@example.test, manager@example.test', subject: '{inspection_title} for {date}', body: 'Score {score}. Done by {inspector_name} at {location}.' };

  it('takes the recipients, the subject and the text of the template\'s saved e-mail template, placeholders filled in', () => {
    expect(emailDefaults(completed(), saved, NOW)).toEqual({
      to: ['quality@example.test', 'manager@example.test'],
      subject: 'Test template - 24 Nov 2026 for 24 Nov 2026',
      message: 'Score 88%. Done by Test Inspector at Test Villa 101.',
    });
  });

  it('is the website\'s own subject and text when the template saved none', () => {
    expect(emailDefaults(completed(), null, NOW)).toEqual({
      to: [],
      subject: 'Test template - 24 Nov 2026 — 24 Nov 2026',
      message: 'Please find attached the inspection report for 24 Nov 2026.\n\nInspection: Test template - 24 Nov 2026\nInspector: Test Inspector\nLocation: Test Villa 101\nScore: 88%',
    });
  });

  it('leaves the location line out when the inspection has none, and says N/A while there is no score', () => {
    const inspection = completed();
    const defaults = emailDefaults({ ...inspection, location_name: null, score: null, completed_at: null }, null, NOW);
    expect(defaults.subject).toBe('Test template - 24 Nov 2026 — 25 Nov 2026');
    expect(defaults.message).not.toContain('Location:');
    expect(defaults.message).toContain('Score: N/A');
    expect(defaults.message).toContain('for 25 Nov 2026');
  });

  it('fills every placeholder the website knows', () => {
    expect(replacePlaceholders('{inspection_title}|{inspector_name}|{location}|{score}|{date}|{completed_at}', {
      inspection_title: 'T',
      inspector_name: 'I',
      location: 'L',
      score: 'S',
      date: 'D',
      completed_at: 'C',
    })).toBe('T|I|L|S|D|C');
  });
});

describe('the made-up rows themselves', () => {
  it('describe a completed inspection of the runner\'s tests', () => {
    const inspection = completed();
    expect(inspection.id).toBe(INSPECTION_ID);
    expect(inspection.status).toBe('completed');
    expect(inspection.score).toBe(88);
    expect(inspection.signatures).toHaveLength(1);
  });
});
