import { DEFAULT_LEAVE_TYPES, DEFAULT_TRANSFER_MODES } from '../choices';
import {
  DESTINATION_MAX,
  MESSAGE_DEPARTURE_PAST,
  MESSAGE_DESTINATION_LONG,
  MESSAGE_DESTINATION_REQUIRED,
  MESSAGE_LEAVE_REQUIRED,
  MESSAGE_PEOPLE_REQUIRED,
  MESSAGE_PEOPLE_TOO_MANY,
  MESSAGE_RETURN_BEFORE,
  MESSAGE_TRANSFER_REQUIRED,
  ON_BEHALF_MAX,
  makePassFormSchema,
  normalizeStage,
  parseForm,
  parseOnBehalf,
  parsePass,
  parsePasses,
  parsePeople,
  peopleProblem,
} from '../schemas';
import { rawPass } from '../testing/portal';

describe('parsePass', () => {
  it('reads a whole pass as the API sends it', () => {
    const pass = parsePass(rawPass({ id: 7, stage: 'approved' }));
    expect(pass).toMatchObject({
      id: 7,
      number: 'EPID/7',
      destination: 'Test Atoll',
      departure_date: '2026-11-24',
      return_date: '2026-11-26',
      transfer_mode: 'Boat',
      leave_type: 'Annual Leave',
      stage: 'approved',
      qr_value: '7',
      person: { staff_id: 'TEST0004', name: 'Test Employee' },
    });
    expect(pass?.steps.map((step) => step.key)).toEqual(['hod', 'hr', 'security']);
  });

  it('turns a stage the app does not know into "unknown", so a newer server never breaks a list', () => {
    expect(parsePass(rawPass({ stage: 'on_the_moon' }))?.stage).toBe('unknown');
    expect(normalizeStage(undefined)).toBe('unknown');
    expect(normalizeStage('gate_rejected')).toBe('gate_rejected');
  });

  it('says "no" to every action when the answer carries no flags', () => {
    const pass = parsePass(rawPass({ can: undefined }));
    expect(pass?.can).toEqual({ edit: false, delete: false, approve: false, reject: false, security_approve: false, security_reject: false });
    const partial = parsePass(rawPass({ can: { edit: true, delete: 'yes' } }));
    expect(partial?.can.edit).toBe(true);
    expect(partial?.can.delete).toBe(false);
  });

  it('falls back to the id when the QR text is missing, as the server puts the id there', () => {
    expect(parsePass(rawPass({ id: 55, qr_value: undefined }))?.qr_value).toBe('55');
    expect(parsePass(rawPass({ id: 56, qr_value: 56 }))?.qr_value).toBe('56');
  });

  it('keeps a pass whose person is not readable, and drops what is not a pass at all', () => {
    expect(parsePass(rawPass({ person: 'nobody' }))?.person).toMatchObject({ staff_id: '', name: '' });
    expect(parsePass({ destination: 'No id' })).toBeNull();
    expect(parsePass(null)).toBeNull();
    expect(parsePass('text')).toBeNull();
  });

  it('leaves a row that is not a pass out of a list instead of failing the list', () => {
    const rows = parsePasses([rawPass({ id: 1 }), { nope: true }, null, rawPass({ id: 2 })]);
    expect(rows.map((row) => row.id)).toEqual([1, 2]);
    expect(parsePasses('not a list')).toEqual([]);
  });
});

describe('parseForm', () => {
  it('reads the lists, the open pass, the capability flag and today', () => {
    const form = parseForm(
      {
        leave_types: [{ value: 'Annual Leave', label: 'Annual Leave' }],
        transfer_modes: [{ value: 'Boat', label: 'Boat' }],
        open_pass: rawPass({ id: 9 }),
        can_create_for_others: true,
        today: '2026-11-20',
      },
      '2000-01-01',
    );
    expect(form.leave_types).toEqual([{ value: 'Annual Leave', label: 'Annual Leave' }]);
    expect(form.open_pass?.id).toBe(9);
    expect(form.can_create_for_others).toBe(true);
    expect(form.today).toBe('2026-11-20');
  });

  it('uses the six leave types and two transfer modes when the answer has none, and the phone day when today is not a date', () => {
    const form = parseForm({ leave_types: [], today: 'soon' }, '2026-11-21');
    expect(form.leave_types).toEqual(DEFAULT_LEAVE_TYPES);
    expect(form.leave_types.map((choice) => choice.label)).toEqual(['Annual Leave', 'Off Day', 'R&R', 'Emergency Leave', 'Business Trip', 'Other']);
    expect(form.transfer_modes).toEqual(DEFAULT_TRANSFER_MODES);
    expect(form.open_pass).toBeNull();
    expect(form.can_create_for_others).toBe(false);
    expect(form.today).toBe('2026-11-21');
    expect(parseForm(null, '2026-11-21').leave_types).toHaveLength(6);
  });

  it('labels a choice with its value when the server sends no label', () => {
    expect(parseForm({ leave_types: [{ value: 'Study Leave' }] }, '2026-11-21').leave_types).toEqual([{ value: 'Study Leave', label: 'Study Leave' }]);
  });
});

describe('parseOnBehalf and parsePeople', () => {
  it('reads the created passes and the people left out', () => {
    const result = parseOnBehalf({
      created: [rawPass({ id: 1 }), { broken: true }],
      skipped: [{ staff_id: 'TEST0012', reason: 'open_pass_exists' }, { reason: 5 }, 'junk'],
    });
    expect(result.created.map((pass) => pass.id)).toEqual([1]);
    expect(result.skipped).toEqual([
      { staff_id: 'TEST0012', reason: 'open_pass_exists' },
      { staff_id: '', reason: 'failed' },
    ]);
    expect(parseOnBehalf(null)).toEqual({ created: [], skipped: [] });
  });

  it('keeps only the people who have a staff ID', () => {
    const people = parsePeople([{ id: 1, staff_id: 'TEST0011', name: 'Test Colleague One' }, { id: 2, name: 'No staff id' }, 5]);
    expect(people).toEqual([{ id: 1, staff_id: 'TEST0011', name: 'Test Colleague One', department: null, position: null, avatar_url: null }]);
    expect(parsePeople(undefined)).toEqual([]);
  });
});

describe('the pass form rules', () => {
  const schema = makePassFormSchema({ today: '2026-11-20' });
  const good = {
    departure_date: '2026-11-24',
    return_date: '2026-11-26',
    destination: '  Test Atoll  ',
    transfer_mode: 'Boat',
    leave_type: 'Annual Leave',
  };
  const messages = (input: Record<string, unknown>) => {
    const parsed = schema.safeParse(input);
    return parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message]));
  };

  it('accepts a good pass and trims the destination', () => {
    const parsed = schema.safeParse(good);
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.destination).toBe('Test Atoll');
  });

  it('accepts a pass that leaves today and comes back the same day', () => {
    expect(schema.safeParse({ ...good, departure_date: '2026-11-20', return_date: '2026-11-20' }).success).toBe(true);
  });

  it('refuses a departure before today (decision D9) and a return before the departure', () => {
    expect(messages({ ...good, departure_date: '2026-11-19' })).toEqual({ departure_date: MESSAGE_DEPARTURE_PAST });
    expect(messages({ ...good, return_date: '2026-11-23' })).toEqual({ return_date: MESSAGE_RETURN_BEFORE });
  });

  it('lets an edit keep the departure the pass already has, even if it is before today', () => {
    const editing = makePassFormSchema({ today: '2026-11-20', originalDeparture: '2026-11-19' });
    expect(editing.safeParse({ ...good, departure_date: '2026-11-19', return_date: '2026-11-21' }).success).toBe(true);
    expect(editing.safeParse({ ...good, departure_date: '2026-11-18', return_date: '2026-11-21' }).success).toBe(false);
  });

  it('asks for every empty field in its own words', () => {
    const empty = messages({ departure_date: '', return_date: '', destination: '   ', transfer_mode: '', leave_type: '' });
    expect(empty.destination).toBe(MESSAGE_DESTINATION_REQUIRED);
    expect(empty.transfer_mode).toBe(MESSAGE_TRANSFER_REQUIRED);
    expect(empty.leave_type).toBe(MESSAGE_LEAVE_REQUIRED);
    expect(empty.departure_date).toBeTruthy();
    expect(empty.return_date).toBeTruthy();
  });

  it('refuses a destination of more than 255 characters', () => {
    expect(messages({ ...good, destination: 'x'.repeat(DESTINATION_MAX + 1) })).toEqual({ destination: MESSAGE_DESTINATION_LONG });
    expect(schema.safeParse({ ...good, destination: 'x'.repeat(DESTINATION_MAX) }).success).toBe(true);
  });
});

describe('peopleProblem', () => {
  it('wants one person at least and thirty at most', () => {
    expect(peopleProblem(0)).toBe(MESSAGE_PEOPLE_REQUIRED);
    expect(peopleProblem(1)).toBeNull();
    expect(peopleProblem(ON_BEHALF_MAX)).toBeNull();
    expect(peopleProblem(ON_BEHALF_MAX + 1)).toBe(MESSAGE_PEOPLE_TOO_MANY);
  });
});
