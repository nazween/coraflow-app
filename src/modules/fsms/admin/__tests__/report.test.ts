/**
 * The month report as the screen lists it (acceptance 1 and 5): each record's completion, the missed checks, the deviations, who
 * entered what, and the record forms a CSV can be shared for, all as the website's report page works them out.
 */
import { FORMS } from '../../board/testing/fixtures';
import type { FormDef } from '../../schemas';
import { completionText, dueText, mapReport, missedState, percent, recordsText, tileCompletion, type ReportModel } from '../report';
import { parseReport } from '../schemas';
import { THIS_MONTH, rawReport } from '../testing/portal';

/** The form definitions of the stand-in bootstrap, as the app reads them. */
const DEFS = FORMS as unknown as Record<string, FormDef>;

const answer = () => ({ report: rawReport() });
/** The report of the fixtures, mapped; the test fails when there is none. */
function model(): ReportModel {
  const report = mapReport(parseReport(answer()) ?? null, DEFS);
  if (!report) throw new Error('the report did not map');
  return report;
}

describe('percent', () => {
  it('rounds to one decimal, as the website does', () => {
    expect(percent(45, 47)).toBe(95.7);
    expect(percent(1, 3)).toBe(33.3);
    expect(percent(2, 3)).toBe(66.7);
    expect(percent(3, 3)).toBe(100);
  });

  it('is 0 of nothing', () => {
    expect(percent(0, 0)).toBe(0);
    expect(percent(5, 0)).toBe(0);
  });
});

describe('the completion of one record', () => {
  it('is the checks done on schedule of those expected', () => {
    expect(tileCompletion({ expected: 20, missed: 2, as_needed: false })).toBe(90);
    expect(tileCompletion({ expected: 22, missed: 0, as_needed: false })).toBe(100);
  });

  it('is nothing for a record kept as needed, and 0 when a scheduled record had nothing expected', () => {
    expect(tileCompletion({ expected: 5, missed: 0, as_needed: true })).toBeNull();
    expect(tileCompletion({ expected: 0, missed: 0, as_needed: false })).toBe(0);
  });

  it('is written as a percentage, or n/a when there is none', () => {
    expect(completionText(95.7)).toBe('95.7%');
    expect(completionText(0)).toBe('0%');
    expect(completionText(null)).toBe('n/a');
  });
});

describe('mapReport', () => {
  it('gives each record its counts, as the website lists them by record', () => {
    const report = model();
    expect(report.tiles.map((tile) => tile.completion)).toEqual([90, 100, null]);
    expect(report.tiles[0]).toStrictEqual({
      key: 'temp_log:u7',
      form: 'temp_log',
      title: 'Test Chiller 1',
      subtitle: 'Temperature',
      ref: 'FSMS_REC_08.B',
      expected: 20,
      done: 18,
      missed: 2,
      deviations: 1,
      late: 1,
      asNeeded: false,
      completion: 90,
    });
    expect(report.tiles[2].asNeeded).toBe(true);
  });

  it('names the month, the completion and what was verified and late in words', () => {
    const report = model();
    expect(report.completionText).toBe('95.7%');
    expect(report.verifiedText).toBe('6 of 10 records verified · 3 lines entered late');
    // One record and one line are said in the singular.
    expect(recordsText({ records: 1, verified: 1, late: 1 })).toBe('1 of 1 record verified · 1 line entered late');
    expect(recordsText({ records: 4, verified: 0, late: 0 })).toBe('0 of 4 records verified · 0 lines entered late');
  });

  it('says of each missed check when it was due and whether it can still be done', () => {
    const report = model();
    expect(report.missed.map((missed) => [missed.dueText, missed.stateLabel])).toEqual([
      ['14:00', 'Not recorded'],
      ['22:00', 'Missed, still open today'],
    ]);
    expect(dueText({ due: null, cadence: 'week' })).toBe('that week');
    expect(dueText({ due: null, cadence: 'month' })).toBe('that month');
    expect(dueText({ due: null, cadence: 'day' })).toBe('that day');
    expect(dueText({ due: '14:00', cadence: 'week' })).toBe('14:00');
    expect(missedState({ still_open: true })).toBe('Missed, still open today');
    expect(missedState({ still_open: false })).toBe('Not recorded');
  });

  it('gives each deviation its reading, corrective action and who entered it', () => {
    const report = model();
    expect(report.deviations).toHaveLength(1);
    expect(report.deviations[0]).toMatchObject({ summary: '4° · 12°', corrective: 'Moved the food to another chiller.', by: 'Test Cook', time: '14:05' });
  });

  it('gives each person their share of the lines', () => {
    const report = model();
    expect(report.people.map((person) => [person.name, person.share])).toEqual([
      ['Test Cook', 1],
      ['Test Steward', 0.125],
    ]);
    expect(report.people[0].late).toBe(3);
  });

  it('lists each record form once for the export, in the order the records show them, with how many records use it', () => {
    const report = model();
    expect(report.formsToExport.map((form) => [form.form, form.tiles])).toEqual([
      ['temp_log', 2],
      ['thawing', 1],
    ]);
    expect(report.formsToExport[0].label).toBe(DEFS.temp_log?.label);
    expect(report.formsToExport[0].ref).toBe(DEFS.temp_log?.ref);
  });

  it('reads a month in which nothing was set up', () => {
    const report = mapReport(parseReport({ report: rawReport(THIS_MONTH, { per: [], missed: [], deviations: [], people: [], totals: { completion: null } }) }) ?? null, DEFS);
    if (!report) throw new Error('the empty report did not map');
    expect(report.tiles).toEqual([]);
    expect(report.formsToExport).toEqual([]);
    expect(report.completionText).toBe('n/a');
    expect(report.people).toEqual([]);
  });

  it('reads nothing when the answer was not a report', () => {
    expect(mapReport(null, DEFS)).toBeNull();
  });
});
