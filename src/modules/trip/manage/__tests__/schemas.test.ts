import { parseTrip } from '../../schemas';
import { detail, trip } from '../../testing/portal';
import {
  RETURN_BEFORE_LEAVE,
  buildCreateBody,
  buildRollCallBody,
  buildUpdateBody,
  emptyFormValues,
  guestMarkKey,
  guestProblem,
  makeTripFormSchema,
  marksOfBody,
  parseCandidates,
  parseCreateResult,
  parseDepartmentNames,
  parseImportSummary,
  parseRollCall,
  serverMarks,
  staffMarkKey,
  tripToFormValues,
} from '../schemas';
import { MARK_LABEL, markConfirm, manageSentence, presentLine, summaryLine } from '../format';
import type { TripFormValues } from '../types';

const LEAVE = '2099-03-14T09:00:00+05:00';
const BACK = '2099-03-14T17:30:00+05:00';

function filled(overrides: Partial<TripFormValues> = {}): TripFormValues {
  return { ...emptyFormValues(), name: 'Sandbank picnic', departure_at: LEAVE, return_at: BACK, location: 'Sample Sandbank', ...overrides };
}

function messages(schema: ReturnType<typeof makeTripFormSchema>, values: TripFormValues): Record<string, string> {
  const result = schema.safeParse(values);
  if (result.success) return {};
  const found: Record<string, string> = {};
  for (const issue of result.error.issues) found[String(issue.path[0])] = issue.message;
  return found;
}

describe('the trip form schema', () => {
  const schema = makeTripFormSchema();

  it('accepts a complete trip', () => {
    expect(messages(schema, filled())).toEqual({});
  });

  it('refuses a return before the departure, on the return field', () => {
    expect(messages(schema, filled({ departure_at: BACK, return_at: LEAVE }))).toEqual({ return_at: RETURN_BEFORE_LEAVE });
  });

  it('accepts a return at the very moment of the departure, and a return on a later day', () => {
    expect(messages(schema, filled({ return_at: LEAVE }))).toEqual({});
    expect(messages(schema, filled({ return_at: '2099-03-16T08:00:00+05:00' }))).toEqual({});
  });

  it('compares the moments, not the texts: the same moment written in another offset is the same moment', () => {
    // 09:00 in Maldives is 04:00 UTC.
    expect(messages(schema, filled({ departure_at: LEAVE, return_at: '2099-03-14T04:00:00Z' }))).toEqual({});
    expect(messages(schema, filled({ departure_at: LEAVE, return_at: '2099-03-14T03:59:00Z' }))).toEqual({ return_at: RETURN_BEFORE_LEAVE });
  });

  it('asks for the name, the two moments and the place', () => {
    expect(messages(schema, emptyFormValues())).toEqual({
      name: 'Enter a name for the trip.',
      departure_at: 'Choose when the trip leaves.',
      return_at: 'Choose when the trip returns.',
      location: 'Enter where the trip goes.',
    });
  });

  it('refuses a moment that is not a real date and time', () => {
    expect(messages(schema, filled({ departure_at: 'tomorrow' })).departure_at).toBe('Choose a real date and time.');
  });

  it('asks for a department only when it is a trip for one department', () => {
    expect(messages(schema, filled({ for_department: false, department: '' }))).toEqual({});
    expect(messages(schema, filled({ for_department: true, department: '  ' }))).toEqual({ department: 'Choose the department.' });
    expect(messages(schema, filled({ for_department: true, department: 'Front Office' }))).toEqual({});
  });

  it('needs at least one place and a whole number', () => {
    expect(messages(schema, filled({ max_participants: 0 })).max_participants).toBe('The trip needs at least one place.');
    expect(messages(schema, filled({ max_participants: 2.5 })).max_participants).toBe('Enter a whole number of places.');
  });

  it('refuses names and places longer than the server takes', () => {
    expect(messages(schema, filled({ name: 'x'.repeat(256) })).name).toContain('255');
    expect(messages(schema, filled({ location: 'x'.repeat(256) })).location).toContain('255');
  });
});

describe('the schema of an edit', () => {
  it('does not let the places go below the people on the trip', () => {
    const schema = makeTripFormSchema({ minPlaces: 6, currentPlaces: 10 });
    expect(messages(schema, filled({ max_participants: 5 })).max_participants).toBe('6 people are on this trip, so it needs at least 6 places.');
    expect(messages(schema, filled({ max_participants: 6 }))).toEqual({});
  });

  it('lets an over-full trip be edited as long as the places are left as they are', () => {
    const schema = makeTripFormSchema({ minPlaces: 8, currentPlaces: 5 });
    expect(messages(schema, filled({ max_participants: 5 }))).toEqual({});
    expect(messages(schema, filled({ max_participants: 6 })).max_participants).toBeDefined();
  });

  it('says "person" and "place" for one', () => {
    const schema = makeTripFormSchema({ minPlaces: 3, currentPlaces: 3 });
    expect(messages(schema, filled({ max_participants: 2 })).max_participants).toBe('3 people are on this trip, so it needs at least 3 places.');
    const one = makeTripFormSchema({ minPlaces: 1, currentPlaces: 1 });
    expect(messages(one, filled({ max_participants: 0 })).max_participants).toBe('The trip needs at least one place.');
  });
});

describe('the bodies the form sends', () => {
  it('sends a new trip with only what is switched on', () => {
    expect(buildCreateBody(filled({ name: '  Sandbank picnic ', location: ' Sample Sandbank ', max_participants: 12, visibility: 'Private' }))).toEqual({
      name: 'Sandbank picnic',
      departure_at: LEAVE,
      return_at: BACK,
      location: 'Sample Sandbank',
      max_participants: 12,
      visibility: 'Private',
    });
  });

  it('adds the department, and "Tell staff" with its channel', () => {
    const body = buildCreateBody(filled({ for_department: true, department: ' Front Office ', notify: true, notify_channel: 'both' }));
    expect(body).toMatchObject({ department: 'Front Office', notify: true, notify_channel: 'both' });
  });

  it('leaves the department and the announcement out when they are switched off, whatever the fields still hold', () => {
    const body = buildCreateBody(filled({ for_department: false, department: 'Front Office', notify: false, notify_channel: 'both' }));
    expect(body).not.toHaveProperty('department');
    expect(body).not.toHaveProperty('notify');
    expect(body).not.toHaveProperty('notify_channel');
  });

  it('sends only the fields of an edit that changed', () => {
    const initial = tripToFormValues(parseTrip(trip({ id: 1 }))!);
    expect(buildUpdateBody(initial, initial)).toEqual({});
    expect(buildUpdateBody({ ...initial, name: 'Island walk', status: 'Closed' }, initial)).toEqual({ name: 'Island walk', status: 'Closed' });
    expect(buildUpdateBody({ ...initial, max_participants: 14, visibility: 'Private' }, initial)).toEqual({ max_participants: 14, visibility: 'Private' });
  });

  it('counts a moment as changed only when it is another moment', () => {
    const initial = tripToFormValues(parseTrip(trip({ id: 1 }))!);
    // The same moment in UTC is not a change.
    expect(buildUpdateBody({ ...initial, departure_at: '2099-03-14T04:00:00Z' }, initial)).toEqual({});
    expect(buildUpdateBody({ ...initial, return_at: '2099-03-14T18:00:00+05:00' }, initial)).toEqual({ return_at: '2099-03-14T18:00:00+05:00' });
  });

  it('makes the form of a trip: status in the control\'s words, department on, notify off', () => {
    const values = tripToFormValues(parseTrip(trip({ id: 1, status: 'cancelled', visibility: 'private', department: 'Front Office', location: null }))!);
    expect(values).toMatchObject({ status: 'Cancelled', visibility: 'Private', for_department: true, department: 'Front Office', location: '', notify: false });
    expect(values.departure_at).toBe(LEAVE);
  });
});

describe('the readers', () => {
  it('reads a people file summary, and nothing else as a summary', () => {
    expect(parseImportSummary({ total_rows: 5, added: 3, unmatched: 1, duplicates: 1, skipped_full: 0, unmatched_list: ['TEST0999', '', 4] })).toEqual({
      total_rows: 5,
      added: 3,
      unmatched: 1,
      duplicates: 1,
      skipped_full: 0,
      unmatched_list: ['TEST0999'],
    });
    expect(parseImportSummary(null)).toBeNull();
    expect(parseImportSummary([1])).toBeNull();
    expect(parseImportSummary({ added: 'many' })).toMatchObject({ added: 0, total_rows: 0, unmatched_list: [] });
  });

  it('reads the answer of a create', () => {
    const answer = parseCreateResult({ trip: detail({ id: 7 }), import: { total_rows: 1, added: 1 }, existed: true });
    expect(answer.trip?.id).toBe(7);
    expect(answer.existed).toBe(true);
    expect(answer.import).toMatchObject({ total_rows: 1, added: 1 });
    expect(parseCreateResult({ trip: null, import: null, existed: false })).toEqual({ trip: null, import: null, existed: false });
    expect(parseCreateResult(undefined)).toEqual({ trip: null, import: null, existed: false });
  });

  it('reads the candidates, leaving out a row with no staff ID', () => {
    const people = parseCandidates([{ id: 1, staff_id: 'TEST0901', name: 'Sample Person 1', department: 'Front Office' }, { id: 2, name: 'No ID' }, 'x']);
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({ staff_id: 'TEST0901', name: 'Sample Person 1', department: 'Front Office' });
    expect(parseCandidates({})).toEqual([]);
  });

  it('reads a roll call', () => {
    const roll = parseRollCall({
      staff: [{ person: { id: 1, staff_id: 'TEST0901', name: 'Sample Person 1' }, present_out: true, present_back: false }, { person: { name: 'x' } }],
      third_party: [{ id: 4, name: ' Sample Guest ', organization: null, present_out: false, present_back: true }, { id: 5, name: ' ' }],
    });
    expect(roll.staff).toHaveLength(1);
    expect(roll.staff[0]).toMatchObject({ present_out: true, present_back: false });
    expect(roll.third_party).toEqual([{ id: 4, name: 'Sample Guest', organization: null, present_out: false, present_back: true }]);
    expect(parseRollCall(null)).toEqual({ staff: [], third_party: [] });
  });

  it('reads the department names, sorted, once each', () => {
    expect(parseDepartmentNames([{ name: 'Kitchen' }, { name: 'Front Office' }, { name: 'Kitchen' }, { name: '' }, {}])).toEqual(['Front Office', 'Kitchen']);
  });
});

describe('the marks of a roll call', () => {
  const roll = parseRollCall({
    staff: [
      { person: { id: 1, staff_id: 'TEST0901', name: 'Sample Person 1' }, present_out: true, present_back: false },
      { person: { id: 2, staff_id: 'TEST0902', name: 'Sample Person 2' }, present_out: false, present_back: true },
    ],
    third_party: [{ id: 4, name: 'Sample Guest', organization: null, present_out: true, present_back: false }],
  });

  it('takes the marks of one direction from the server\'s', () => {
    expect(serverMarks(roll, 'depart')).toEqual({ [staffMarkKey('TEST0901')]: true, [staffMarkKey('TEST0902')]: false, [guestMarkKey(4)]: true });
    expect(serverMarks(roll, 'return')).toEqual({ [staffMarkKey('TEST0901')]: false, [staffMarkKey('TEST0902')]: true, [guestMarkKey(4)]: false });
    expect(serverMarks(undefined, 'depart')).toEqual({});
  });

  it('builds ONE body with every person and guest, ticked or not', () => {
    const body = buildRollCallBody(roll, 'depart', { [staffMarkKey('TEST0902')]: true });
    expect(body).toEqual({
      mode: 'depart',
      staff: [
        { staff_id: 'TEST0901', present: false },
        { staff_id: 'TEST0902', present: true },
      ],
      third_party: [{ id: 4, present: false }],
    });
  });

  it('reads the marks of a body back (what a queued roll call holds)', () => {
    const body = buildRollCallBody(roll, 'return', { [staffMarkKey('TEST0901')]: true, [guestMarkKey(4)]: true });
    expect(marksOfBody(body)).toEqual({ mode: 'return', marks: { [staffMarkKey('TEST0901')]: true, [staffMarkKey('TEST0902')]: false, [guestMarkKey(4)]: true } });
    expect(marksOfBody({ mode: 'sideways' })).toBeNull();
    expect(marksOfBody(null)).toBeNull();
  });
});

describe('the guest sheet', () => {
  it('needs a name and keeps the organisation optional', () => {
    expect(guestProblem({ name: '', organization: '' })).toEqual({ name: "Enter the guest's name." });
    expect(guestProblem({ name: 'Sample Guest', organization: '' })).toBeNull();
    expect(guestProblem({ name: 'Sample Guest', organization: 'x'.repeat(256) })?.organization).toContain('255');
  });
});

describe('the words', () => {
  it('says what a people file did, leaving out what is zero', () => {
    expect(summaryLine({ total_rows: 5, added: 3, unmatched: 1, duplicates: 1, skipped_full: 0, unmatched_list: [] })).toBe('3 added, 1 already there, 1 not found.');
    expect(summaryLine({ total_rows: 2, added: 0, unmatched: 0, duplicates: 0, skipped_full: 2, unmatched_list: [] })).toBe('0 added, 2 skipped because the trip is full.');
  });

  it('says "This trip is full." for a full refusal and the server\'s sentence for the others', () => {
    expect(manageSentence({ reason: 'full', message: 'There are no places left.' })).toBe('This trip is full.');
    expect(manageSentence({ reason: 'duplicate', message: 'x' })).toBe('Another trip already has this name, time and place.');
    expect(manageSentence({ reason: 'paused', message: 'Paused.' })).toBe('Paused.');
    expect(manageSentence({ reason: null, message: '' })).toBe("That didn't go through. Try again.");
  });

  it('counts the people present and words the confirmation of each mark', () => {
    expect(presentLine(3, 12)).toBe('3 of 12 present');
    expect(MARK_LABEL).toEqual({ depart: 'Mark as left', return: 'Mark as returned' });
    expect(markConfirm('depart', 3, 12)).toMatchObject({ title: 'Mark this trip as left?', confirmLabel: 'Mark as left' });
    expect(markConfirm('return', 3, 12).message).toContain('3 of 12 present');
  });
});
