/** The mappers: what the answers of the attendance endpoints become, and what is left out or defaulted when an answer is odd. */
import {
  dayTypeLabel,
  isFullSheet,
  normaliseOffDays,
  parseNewForm,
  parsePersonRef,
  parseSheet,
  parseSheetList,
  parseSummary,
  parseWriteAnswer,
  readTime,
} from '../schemas';
import { EMPLOYEE, HOD, OTHER, PERIOD, rawForm, rawList, rawRow, rawSheet, rawSummary } from '../sheets/testing/portal';

describe('a sheet', () => {
  it('maps a full sheet: header, usual times, one row per day, day types, signatures, can and trail', () => {
    const sheet = parseSheet(
      rawSheet({
        status: 'approved',
        has_hod_signature: true,
        approver: HOD,
        approved_at: '2026-12-21T09:30:00+05:00',
        submitted_at: '2026-12-20T14:05:00+05:00',
        can: { edit: false, fill: false, submit: false, withdraw: false, sign: false, send_back: false, return: true, export: true },
        trail: [{ at: '2026-12-20T14:05:00+05:00', at_label: '20 Dec 2026, 14:05', text: 'Test Employee submitted the sheet' }],
      }),
    );
    expect(sheet).toMatchObject({
      id: 301,
      status: 'approved',
      name: 'Test Employee',
      position: 'Test Cook',
      department: 'Test Kitchen',
      period: PERIOD,
      has_staff_signature: true,
      has_hod_signature: true,
      has_last_hod_signature: false,
      return_note: null,
      period_ended: true,
      usual: { shift1_in: '09:00', shift1_out: '18:00', break_in: null, weekly_off_days: [5] },
    });
    expect(sheet?.rows).toHaveLength(30);
    expect(sheet?.rows[0]).toMatchObject({ date: '2026-11-21', type: 'work', ot_hours: null, ot_typed: false, edited: false });
    expect(sheet?.rows[0].times).toEqual({ shift1_in: '09:00', shift1_out: '18:00', break_in: null, break_out: null, shift2_in: null, shift2_out: null, ot_start: null, ot_end: null });
    expect(sheet?.day_types.map((type) => type.key)).toEqual(['work', 'OFF', 'AL', 'RR', 'EL', 'SL', 'PH', 'blank']);
    expect(sheet?.can).toEqual({ edit: false, fill: false, submit: false, withdraw: false, sign: false, send_back: false, return: true, export: true });
    expect(sheet?.approver).toMatchObject({ staff_id: 'TEST0002', name: 'Test Hod' });
    expect(sheet?.trail).toEqual([{ at: '2026-12-20T14:05:00+05:00', at_label: '20 Dec 2026, 14:05', text: 'Test Employee submitted the sheet' }]);
  });

  it('keeps the trail out for a person who does not get one', () => {
    expect(parseSheet(rawSheet())?.trail).toBeNull();
  });

  it('reads times without their seconds, and anything that is not a time as none', () => {
    expect(readTime('09:00:00')).toBe('09:00');
    expect(readTime(' 18:30 ')).toBe('18:30');
    expect(readTime('')).toBeNull();
    expect(readTime(null)).toBeNull();
    expect(readTime(900)).toBeNull();
    const sheet = parseSheet(rawSheet({ rows: [rawRow('2026-11-21', { times: { shift1_in: '08:00:00', shift1_out: '' } })] }));
    expect(sheet?.rows[0].times.shift1_in).toBe('08:00');
    expect(sheet?.rows[0].times.shift1_out).toBeNull();
  });

  it('sorts and de-duplicates the weekly off days and drops what is not a weekday', () => {
    expect(normaliseOffDays([6, '5', 5, 9, 0, 'x'])).toEqual([5, 6]);
    expect(normaliseOffDays(null)).toEqual([]);
  });

  it('is tolerant: a missing `can` flag is "no", an unknown status is read as a draft while the other `can` flags stay as sent, a row without a date is dropped', () => {
    const sheet = parseSheet({ ...rawSheet({ status: 'mystery' }), can: { edit: true }, rows: [{ junk: true }, rawRow('2026-11-21')] });
    expect(sheet?.status).toBe('draft');
    expect(sheet?.can).toEqual({ edit: true, fill: false, submit: false, withdraw: false, sign: false, send_back: false, return: false, export: false });
    expect(sheet?.rows).toHaveLength(1);
  });

  it('is not a sheet without an id, a period, `can` or rows', () => {
    expect(parseSheet(null)).toBeNull();
    expect(parseSheet({})).toBeNull();
    expect(parseSheet({ ...rawSheet(), id: 'x' })).toBeNull();
    expect(parseSheet({ ...rawSheet(), period: null })).toBeNull();
    expect(parseSheet({ ...rawSheet(), rows: undefined })).toBeNull();
  });

  it('falls back to the portal\'s own day types when the answer has none', () => {
    const sheet = parseSheet({ ...rawSheet(), day_types: undefined });
    expect(sheet?.day_types.map((type) => type.label)).toEqual(['Work', 'OFF', 'AL', 'R&R', 'EL', 'SL', 'PH', '']);
  });

  it('labels a day type: the server\'s word, "Blank" for the empty one, the key when it is unknown', () => {
    const types = parseSheet(rawSheet())!.day_types;
    expect(dayTypeLabel('RR', types)).toBe('R&R');
    expect(dayTypeLabel('blank', types)).toBe('Blank');
    expect(dayTypeLabel('work', types)).toBe('Work');
    expect(dayTypeLabel('XX', types)).toBe('XX');
  });
});

describe('a person block', () => {
  it('is null for no block, and keeps the staff id and the id apart', () => {
    expect(parsePersonRef(null)).toBeNull();
    expect(parsePersonRef(EMPLOYEE)).toMatchObject({ id: 9004, staff_id: 'TEST0004', name: 'Test Employee', department: 'Test Kitchen' });
  });
});

describe('the answer of a write', () => {
  it('is the full sheet when the caller may still open it', () => {
    const answer = parseWriteAnswer({ sheet: rawSheet({ id: 5 }) });
    expect(answer.sheet?.id).toBe(5);
    expect(answer.summary).toBeNull();
  });

  it('is the Summary when the caller may not (an HOD who sent a sheet back): told apart by `can`', () => {
    const answer = parseWriteAnswer({ sheet: rawSummary({ id: 6 }) });
    expect(isFullSheet(rawSummary())).toBe(false);
    expect(answer.sheet).toBeNull();
    expect(answer.summary?.id).toBe(6);
  });

  it('is empty for a body that is neither', () => {
    expect(parseWriteAnswer(null)).toEqual({ sheet: null, summary: null });
  });
});

describe('the lists', () => {
  it('maps every section and flag of GET /attendance-sheets', () => {
    const list = parseSheetList(
      rawList({
        mine: [rawSummary({ id: 1, status: 'draft', return_note: true }), rawSummary({ id: 2, status: 'approved', approved_at: '2026-12-21T09:30:00+05:00' })],
        is_hod: true,
        is_hr: true,
        can_start: false,
        to_sign: [rawSummary({ id: 3, status: 'submitted', owner: OTHER, submitted_at: '2026-12-20T14:05:00+05:00' })],
        signed: [rawSummary({ id: 4, status: 'approved' })],
        staff_sheets: [rawSummary({ id: 5 })],
      }),
    );
    expect(list.mine.map((s) => [s.id, s.status, s.return_note])).toEqual([[1, 'draft', true], [2, 'approved', false]]);
    expect(list).toMatchObject({ can_use: true, can_start: false, is_hod: true, is_hr: true });
    expect(list.to_sign[0]).toMatchObject({ id: 3, status: 'submitted', owner: { staff_id: 'TEST0021' }, submitted_at: '2026-12-20T14:05:00+05:00' });
    expect(list.signed).toHaveLength(1);
    expect(list.staff_sheets).toHaveLength(1);
  });

  it('is empty and "no" for everything when the answer is not an object, and drops summaries it cannot read', () => {
    expect(parseSheetList(null)).toEqual({ mine: [], can_use: false, can_start: false, staff_sheets: [], is_hod: false, to_sign: [], signed: [], is_hr: false });
    expect(parseSheetList({ mine: [{ id: 'x' }, { id: 7 }, rawSummary({ id: 8 })] }).mine.map((s) => s.id)).toEqual([8]);
    expect(parseSummary({ id: 9, period: PERIOD })?.status).toBe('draft');
  });

  it('keeps the name and designation an HR row carries', () => {
    expect(parseSummary(rawSummary({ name: 'Test Employee', position: 'Test Cook' }))).toMatchObject({ name: 'Test Employee', position: 'Test Cook' });
  });
});

describe('the new-sheet form', () => {
  it('maps the periods, the choice, the signature flag and the people sysadmin may pick', () => {
    const form = parseNewForm(
      rawForm({
        has_last_signature: true,
        staff_choices: [OTHER, { id: 1, staff_id: '', name: 'No staff id' }],
        for_user: OTHER,
      }),
    );
    expect(form.periods.map((period) => period.key)).toEqual(['2026-10-21', '2026-11-21', '2026-12-21']);
    expect(form).toMatchObject({ current: '2026-11-21', selected: '2026-11-21', has_last_signature: true });
    expect(form.staff_choices).toEqual([{ id: 9021, staff_id: 'TEST0021', name: 'Test Colleague One', department: 'Test Bakery', position: 'Test Baker', avatar_url: null }]);
    expect(form.for_user).toMatchObject({ staff_id: 'TEST0021' });
  });

  it('is empty when the answer is not an object', () => {
    expect(parseNewForm(undefined)).toEqual({ periods: [], current: null, selected: null, has_last_signature: false, staff_choices: [], for_user: null });
  });
});
