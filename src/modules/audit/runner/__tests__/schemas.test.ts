/**
 * schemas.ts: the answers the runner and the report read beyond the core's schemas, and the form of "send the report".
 * The rows are made up and shaped as the website's dispatcher answers (audit.md).
 */
import { parseInspectionAccess, parseEmailTemplates, parseReportStatus, parseSentReport, sendReportSchema, splitRecipients } from '../schemas';

describe('the access answer', () => {
  it('is {editable} in the flags the website sends', () => {
    expect(parseInspectionAccess({ editable: false })).toEqual({ editable: false });
    expect(parseInspectionAccess({ editable: true })).toEqual({ editable: true });
    expect(parseInspectionAccess({ editable: '1' })).toEqual({ editable: true });
    expect(parseInspectionAccess({ editable: 0 })).toEqual({ editable: false });
  });

  it('is null when the answer says nothing, so the runner does not mistake it for a no', () => {
    expect(parseInspectionAccess(null)).toBeNull();
    expect(parseInspectionAccess({})).toBeNull();
    expect(parseInspectionAccess({ editable: 'maybe' })).toBeNull();
    expect(parseInspectionAccess('x')).toBeNull();
  });
});

describe('the answers of sending the report', () => {
  it('reads the token of a send', () => {
    expect(parseSentReport({ token: 'abc', sent_to: 2 })).toEqual({ token: 'abc', sent_to: 2, replayed: false });
  });

  it('reads a replay (data null) as "queued, progress unknown", never reading a token', () => {
    expect(parseSentReport(null)).toEqual({ token: null, sent_to: null, replayed: true });
    expect(parseSentReport({})).toEqual({ token: null, sent_to: null, replayed: false });
  });

  it('reads the progress state, and "unknown" when the server knows nothing yet', () => {
    expect(parseReportStatus({ state: { status: 'processing', stage: 'pdf', percent: 40, message: 'Building the PDF', sent_to: 1 } })).toEqual({
      status: 'processing',
      stage: 'pdf',
      percent: 40,
      message: 'Building the PDF',
      sent_to: 1,
    });
    expect(parseReportStatus({ state: { status: 'unknown', percent: 0, message: 'No progress yet…' } })).toMatchObject({ status: 'unknown', percent: 0 });
    expect(parseReportStatus({ state: null })).toBeNull();
    expect(parseReportStatus({})).toBeNull();
  });

  it('reads the saved e-mail templates of a template, dropping rows without an id', () => {
    const templates = parseEmailTemplates({ templates: [{ id: 3, template_id: '9', name: 'Weekly', recipients: 'a@example.test, b@example.test', subject: 'Hi' }, { name: 'no id' }] });
    expect(templates).toEqual([{ id: 3, template_id: 9, name: 'Weekly', recipients: 'a@example.test, b@example.test', subject: 'Hi', body: null }]);
    expect(parseEmailTemplates({ templates: null })).toEqual([]);
    expect(parseEmailTemplates(null)).toEqual([]);
  });
});

describe('the form that sends a report', () => {
  it('takes comma separated addresses and a subject', () => {
    expect(sendReportSchema.safeParse({ to: 'one@example.test, two@example.test', subject: 'Report', message: '' }).success).toBe(true);
  });

  it('refuses a missing recipient, a wrong address and an empty subject, each with a sentence', () => {
    const result = sendReportSchema.safeParse({ to: '', subject: '', message: '' });
    expect(result.success).toBe(false);
    if (!result.success) {
      const messages = result.error.issues.map((issue) => issue.message);
      expect(messages).toContain('Add at least one recipient.');
      expect(messages).toContain('Add a subject.');
    }
    const bad = sendReportSchema.safeParse({ to: 'not an address', subject: 'Report', message: '' });
    expect(bad.success).toBe(false);
  });

  it('splits the recipients the way the website does: by comma, trimmed, without doubles or blanks', () => {
    expect(splitRecipients(' a@example.test, b@example.test,,a@example.test ')).toEqual(['a@example.test', 'b@example.test']);
    expect(splitRecipients('')).toEqual([]);
  });
});
