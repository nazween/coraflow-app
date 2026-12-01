/**
 * The admin answers as the app reads them, and the pure mappers the screens draw from (acceptance 1 to 6): the dashboard widgets, visits
 * by room, the rooms board nested per room and its two filters, the reminder cards and the body of a save, the visit editor's diff (only
 * changed fields), the reset reason, Log status and the two reports.
 */
import type { ApiError } from '@/lib/api';
import * as keys from '../keys';
import {
  RESET_REASON_MAX,
  RESET_REASON_MIN,
  STATUS_FILTERS,
  attendantOptions,
  attendantPeople,
  dashboardWidgets,
  filterRooms,
  formValues,
  groupVisitsByRoom,
  humanizeKey,
  notServiced,
  parseAttendants,
  parseDashboard,
  parseEditor,
  parseGateway,
  parseLogStatus,
  parseReports,
  parseRoomsBoard,
  parseSummary,
  parseVisitForm,
  refusedRecipients,
  reminderBody,
  reportDraftError,
  reportRangeError,
  resetReasonError,
  roomStatusLabel,
  safeCommandUrl,
  statusFilterOf,
  visitDiff,
  visitFormSchema,
} from '../schemas';
import { COMMAND_URL, DAY, PEOPLE, attendantsJson, dashboardJson, editorJson, gatewayJson, housekeepingReportJson, logStatusJson, minibarReportJson, roomsBoardJson, rolloverCard, summary, visit, visits } from '../testing/fixtures';

const form = () => parseEditor(editorJson()).form;

describe('the dashboard', () => {
  it('reads the date, the summary, the visits and no banner', () => {
    const board = parseDashboard(dashboardJson());
    expect(board.date).toBe(DAY);
    expect(board.summary).toEqual(summary());
    expect(board.visits).toHaveLength(6);
    expect(board.rollover_notice).toBeNull();
  });

  it('keeps the admin keys of a visit: its place on the board, what was handed over and who logged it', () => {
    const [first] = parseDashboard(dashboardJson()).visits;
    expect(first).toMatchObject({ id: 501, room_no: '101', service_slot: 'morning', outcome: 'done', sort_order: 101, can_edit: true });
    expect(first.handed_over).toBe('bath towel x2, Beddings changed');
    expect(first.logged_by).toMatchObject({ id: 21, staff_id: 'TEST0021', name: 'Test Attendant One' });
    expect(first.activity).toBeNull();
  });

  it('reads the rollover banner when the server sends one, and leaves it out otherwise', () => {
    expect(parseDashboard(dashboardJson({ rollover_notice: { board_date: '2026-11-23', board_label: 'Tuesday 24 November', reminder_time: '06:00', last_rollover: null } })).rollover_notice).toEqual({
      board_date: '2026-11-23',
      board_label: 'Tuesday 24 November',
      reminder_time: '06:00',
      last_rollover: null,
    });
    expect(parseDashboard(dashboardJson({ rollover_notice: {} })).rollover_notice).toBeNull();
  });

  it('leaves out a visit it cannot make sense of, and never fails the whole answer', () => {
    const board = parseDashboard(dashboardJson({ visits: [{ id: 'nope', room_no: '999' }, ...visits()] }));
    expect(board.visits).toHaveLength(6);
    expect(parseDashboard(null)).toEqual({ date: '', summary: expect.any(Object), visits: [], rollover_notice: null });
  });
});

describe('the count widgets (acceptance 1)', () => {
  it('are Done, In progress, Not serviced and Total, from the summary', () => {
    expect(dashboardWidgets(parseSummary(summary()))).toEqual([
      { key: 'done', label: 'Done', value: 3, caption: expect.any(String) },
      { key: 'in_progress', label: 'In progress', value: 2, caption: expect.any(String) },
      { key: 'not_serviced', label: 'Not serviced', value: 2, caption: expect.any(String) },
      { key: 'total', label: 'Total', value: 6, caption: expect.any(String) },
    ]);
  });

  it('count every service that was not done as Not serviced, also when the server leaves its own count out', () => {
    const { dnd_refused, ...rest } = summary({ dnd: 1, double_lock: 1, refused: 1, refused_items: 1 });
    expect(notServiced(parseSummary(rest))).toBe(4);
    expect(notServiced(parseSummary(summary({ dnd_refused: '3' })))).toBe(3);
    expect(notServiced(parseSummary(undefined))).toBe(0);
  });

  it('give a zero a positive caption, and otherwise say what the number counts', () => {
    const zero = dashboardWidgets(parseSummary({ total: 0 }));
    expect(zero.map((widget) => [widget.label, widget.value, widget.caption])).toEqual([
      ['Done', 0, 'no service done yet'],
      ['In progress', 0, 'none being serviced'],
      ['Not serviced', 0, 'every service was done'],
      ['Total', 0, 'no visits yet'],
    ]);
    expect(dashboardWidgets(parseSummary(summary({ total: 1, completed: 1, in_progress: 0, dnd: 0, refused: 0, refused_items: 0, dnd_refused: 0 }))).map((widget) => widget.caption)).toEqual([
      'of 1 visit',
      'none being serviced',
      'every service was done',
      'visits on this day',
    ]);
  });

  it('read the counts as whole numbers, and a missing count as 0', () => {
    expect(parseSummary({ total: '6', completed: 2.9 })).toMatchObject({ total: 6, completed: 2, in_progress: 0, dnd_refused: 0 });
  });
});

describe('visits by room', () => {
  it('groups the visits by room in the order of the board, the morning before the evening', () => {
    const groups = groupVisitsByRoom(parseDashboard(dashboardJson()).visits);
    expect(groups.map((group) => group.room_no)).toEqual(['101', '102', '103', '104']);
    expect(groups[0].services.morning?.id).toBe(501);
    expect(groups[0].services.evening?.id).toBe(502);
    expect(groups[2].services.evening).toBeNull();
    expect(groups[0]).toMatchObject({ status: 'OCC', pax: 2 });
  });
});

describe('the attendants and the reminder cards (acceptance 3)', () => {
  it('lists the team with its rooms, and both cards', () => {
    const team = parseAttendants(attendantsJson());
    expect(team.allocation_error).toBe(false);
    expect(team.attendants.map((row) => row.name)).toEqual(['Test Admin One', 'Test Portal Admin', 'Test Attendant One', 'Test Attendant Two', 'Test Minibar One']);
    expect(team.attendants[2]).toMatchObject({ staff_id: 'TEST0021', role_label: 'Attendant', area: 'Block A', supervisor: 'Test Admin One', rooms: ['101', '103'] });
    expect(team.reminder_card?.pickable.map((person) => person.name)).toEqual(['Test Admin One', 'Test Admin Two', 'Test Portal Admin']);
    expect(team.reminder_card?.pickable[1].has_phone).toBe(false);
    expect(team.log_reminder_card?.pickable.map((person) => [person.name, person.has_push])).toEqual([
      ['Test Admin One', true],
      ['Test Admin Two', false],
    ]);
  });

  it('a card the website would not show is null', () => {
    const team = parseAttendants(attendantsJson({ reminder_card: null, log_reminder_card: null }));
    expect(team.reminder_card).toBeNull();
    expect(team.log_reminder_card).toBeNull();
  });

  it('no phone number is ever kept: only whether a person has one', () => {
    const neverKept = 'a-number-the-app-must-never-keep';
    const team = parseAttendants(attendantsJson({ reminder_card: rolloverCard({ pickable: [{ ...PEOPLE.admin, phone: neverKept, has_phone: true }] }) }));
    expect(JSON.stringify(team)).not.toContain(neverKept);
    expect(team.reminder_card?.pickable[0]).not.toHaveProperty('phone');
  });
});

describe('the rooms board (acceptance 2): nested per room', () => {
  it('reads each room with its status, census, both services, notes and Minibar, and the allocation at the top', () => {
    const board = parseRoomsBoard(roomsBoardJson());
    expect(board.date).toBe(DAY);
    expect(board.allocation_error).toBe(false);
    expect(board.allocation).toEqual([
      { name: 'Test Attendant One', staff_id: 'TEST0021', area: 'Block A', supervisor: 'Test Admin One', rooms: ['101', '103'] },
      { name: 'Test Attendant Two', staff_id: 'TEST0022', area: 'Block B', supervisor: 'Test Admin One', rooms: ['102', '104'] },
    ]);
    const [r101, r102, r103] = board.rooms;
    expect(r101).toMatchObject({
      room_no: '101',
      sort_order: 101,
      info: { status: 'OCC', label: 'Occupied' },
      census: { adults: 2, children: 1 },
      notes: expect.any(Array),
      earlier_comment: null,
      minibar: { status: 'refilled', label: 'Minibar refilled', total: 3 },
    });
    expect(r101.notes).toHaveLength(2);
    expect(r101.visits.morning?.id).toBe(501);
    expect(r101.visits.evening?.id).toBe(502);
    // A guest name in a census row never reaches the app.
    expect(Object.keys(r101.census ?? {}).sort()).toEqual(['adults', 'children', 'room', 'status']);
    expect(r102.earlier_comment).toBe('Needs extra pillows.');
    expect(r103.census).toBeNull();
    expect(r103.visits.evening).toBeNull();
  });

  it('a TV board that could not be read is said, and no visit is lost', () => {
    const board = parseRoomsBoard({ ...roomsBoardJson(), allocation_error: true });
    expect(board.allocation_error).toBe(true);
    expect(parseRoomsBoard({ rooms: 'nope' }).rooms).toEqual([]);
  });

  it('filters by status over either service of the room, and Not serviced is any of the four outcomes', () => {
    const rooms = parseRoomsBoard(roomsBoardJson()).rooms;
    const names = (status: string) => filterRooms(rooms, { status: statusFilterOf(status), attendant: null }).map((room) => room.room_no);
    expect(names('all')).toEqual(['101', '102', '103', '104']);
    expect(names('done')).toEqual(['101', '102']);
    expect(names('in_progress')).toEqual(['101', '103']);
    expect(names('to_do')).toEqual(['103', '104']);
    expect(names('not_serviced')).toEqual(['102', '104']);
    // A value the route does not know is no filter.
    expect(statusFilterOf('lunch')).toBe('all');
    expect(statusFilterOf(undefined)).toBe('all');
    expect(STATUS_FILTERS.map((filter) => filter.value)).toEqual(['all', 'to_do', 'in_progress', 'done', 'not_serviced']);
  });

  it('filters by attendant: who is allocated the room, or logged either of its services', () => {
    const board = parseRoomsBoard(roomsBoardJson());
    expect(attendantOptions(board.rooms, board.allocation).map((option) => [option.name, option.rooms])).toEqual([
      ['Test Attendant One', 2],
      ['Test Attendant Two', 2],
    ]);
    expect(filterRooms(board.rooms, { status: 'all', attendant: 'Test Attendant One' }, board.allocation).map((room) => room.room_no)).toEqual(['101', '103']);
    expect(filterRooms(board.rooms, { status: 'in_progress', attendant: 'Test Attendant Two' }, board.allocation)).toEqual([]);
    // Without the allocation only the visits name the attendant.
    expect(attendantOptions(board.rooms, [])).toEqual([
      { name: 'Test Attendant One', rooms: 2 },
      { name: 'Test Attendant Two', rooms: 2 },
    ]);
  });

  it('offers the attendants for the picker with the staff id the board knows, and keeps who logged a visit', () => {
    const board = parseRoomsBoard(roomsBoardJson());
    expect(attendantPeople(board.rooms, board.allocation)).toEqual([
      { id: 21, staff_id: 'TEST0021', name: 'Test Attendant One', avatar_url: null, department: null },
      { id: 22, staff_id: 'TEST0022', name: 'Test Attendant Two', avatar_url: null, department: null },
    ]);
    expect(board.rooms[0].visits.morning?.logged_by?.name).toBe('Test Attendant One');
    // Somebody the board names by name only still gets an id of their own, so two of them are never one row.
    const named = parseRoomsBoard({ rooms: [{ room_no: '101', visits: { morning: { ...visit({ id: 1, room_no: '101' }), logged_by: null, attendant: 'Test Board Person' } } }], allocation: [{ name: 'Test Other Person', staff_id: null, rooms: [] }] });
    expect(attendantPeople(named.rooms, named.allocation).map((person) => [person.id, person.staff_id, person.name])).toEqual([
      [-1, '', 'Test Board Person'],
      [-2, '', 'Test Other Person'],
    ]);
  });
});

describe('the visit editor (acceptance 4)', () => {
  it('reads the form, the two services of the day and what Reset may take back', () => {
    const editor = parseEditor(editorJson());
    expect(editor.visit?.id).toBe(501);
    expect(editor.visit?.activity?.closed).toBe('Closed by the attendant');
    expect(editor.form).toEqual({ status: 'OCC', pax: 2, arr_time: '', in_at: '09:05', out_at: '09:40', dnd: false, refused: false, double_lock: false, refused_items: false, comment: 'Extra towels by the pool.' });
    expect(editor.slots.evening?.id).toBe(502);
    expect(editor.reset_targets.map((target) => [target.id, target.label, target.current])).toEqual([
      [501, 'Morning', false],
      [502, 'Evening', true],
    ]);
    expect(editor.reset_selected).toBe(501);
    expect(editor.reset_note).toBeNull();
  });

  it('sends only the fields that changed, and nothing when nothing did', () => {
    const stored = form();
    const start = formValues(stored);
    expect(start).toEqual({ status: 'OCC', pax: '2', arr_time: '', in_at: '09:05', out_at: '09:40', outcome: '', comment: 'Extra towels by the pool.' });
    expect(visitDiff(start, stored)).toEqual({});

    expect(visitDiff({ ...start, pax: '3' }, stored)).toEqual({ pax: 3 });
    expect(visitDiff({ ...start, status: 'DEP', comment: 'Left early.' }, stored)).toEqual({ status: 'DEP', comment: 'Left early.' });
    expect(visitDiff({ ...start, in_at: '09:06', out_at: '10:00', arr_time: '14:20' }, stored)).toEqual({ in_at: '09:06', out_at: '10:00', arr_time: '14:20' });
    // Every field at once.
    expect(visitDiff({ ...start, pax: '', status: 'VAC', arr_time: '15:00', in_at: '08:50', out_at: '', outcome: 'dnd', comment: '' }, stored)).toEqual({
      status: 'VAC',
      pax: null,
      arr_time: '15:00',
      in_at: '08:50',
      out_at: null,
      dnd: true,
      comment: null,
    });
    // The other three outcomes were not ticked before, so they are left out: only what changed is sent.
  });

  it('reads a cleared pax, time or comment as null, and does not send what only looks different', () => {
    // The server sends no pax, arrival time or comment as null, and the inputs hold '' for each.
    const stored = parseVisitForm({ ...(editorJson().form as object), pax: null, arr_time: null, out_at: '', comment: null });
    const start = formValues(stored);
    expect(start).toMatchObject({ pax: '', arr_time: '', out_at: '', comment: '' });
    expect(visitDiff(start, stored)).toEqual({});
    expect(visitDiff({ ...start, pax: '0' }, stored)).toEqual({ pax: 0 });
    expect(visitDiff({ ...formValues(form()), out_at: '' }, form())).toEqual({ out_at: null });
  });

  it('keeps the four outcomes one at a time: picking one unticks the others, but only when they were ticked', () => {
    const stored = { ...form(), dnd: true };
    const start = formValues(stored);
    expect(start.outcome).toBe('dnd');
    expect(visitDiff({ ...start, outcome: 'refused' }, stored)).toEqual({ dnd: false, refused: true });
    expect(visitDiff({ ...start, outcome: '' }, stored)).toEqual({ dnd: false });
    expect(visitDiff({ ...start, outcome: 'dnd' }, stored)).toEqual({});
  });

  it('the form refuses a time or a pax that is not one', () => {
    const good = formValues(form());
    const check = (values: Record<string, unknown>) => visitFormSchema.safeParse({ ...good, ...values }).success;
    expect(check({})).toBe(true);
    expect(check({ pax: '' })).toBe(true);
    expect(check({ pax: '65536' })).toBe(false);
    expect(check({ pax: 'two' })).toBe(false);
    expect(check({ out_at: '9:40' })).toBe(false);
    expect(check({ out_at: '24:00' })).toBe(false);
    expect(check({ out_at: '' })).toBe(true);
    expect(check({ in_at: '' })).toBe(false);
    expect(check({ outcome: 'maybe' })).toBe(false);
    expect(check({ status: 'XYZ' })).toBe(false);
  });

  it('the reset reason is 3 to 200 characters once its whitespace is collapsed', () => {
    expect(RESET_REASON_MIN).toBe(3);
    expect(RESET_REASON_MAX).toBe(200);
    expect(resetReasonError('Wrong room')).toBeNull();
    expect(resetReasonError('a  b')).toBeNull();
    expect(resetReasonError('no')).toBe('Give a reason of at least 3 characters.');
    expect(resetReasonError('   ')).toBe('Give a reason of at least 3 characters.');
    expect(resetReasonError('x'.repeat(201))).toBe('The reason can be at most 200 characters.');
  });
});

describe('the reminders', () => {
  const error = (fields: Record<string, string[]>) => ({ status: 422, code: 'validation_failed', message: 'Please check the form.', fields } as ApiError);

  it('names the recipients the server refused, with the sentence for each', () => {
    expect(reminderBody(true, [11, 12])).toEqual({ enabled: true, user_ids: [11, 12] });
    expect(reminderBody(false, [])).toEqual({ enabled: false, user_ids: [] });

    const people = parseAttendants(attendantsJson()).attendants;
    expect(refusedRecipients(error({ 'user_ids.1': ['Choose recipients from the list.'] }), 'user_ids', [21, 22], people)).toEqual([
      { person: expect.objectContaining({ name: 'Test Attendant Two' }), message: 'Choose recipients from the list.' },
    ]);
    expect(refusedRecipients(error({ 'log_user_ids.0': ['Choose recipients from the list.'] }), 'log_user_ids', [21], people)).toEqual([
      { person: expect.objectContaining({ name: 'Test Attendant One' }), message: 'Choose recipients from the list.' },
    ]);
    expect(refusedRecipients(error({ enabled: ['The switch is required.'] }), 'user_ids', [21], people)).toEqual([]);
    expect(refusedRecipients(new Error('offline'), 'user_ids', [21], people)).toEqual([]);
  });

  it('reads the gateway state with its label and note', () => {
    expect(parseGateway(gatewayJson())).toEqual({ state: 'connected', label: 'WhatsApp gateway: connected', note: null });
    expect(parseGateway(gatewayJson({ state: 'not_connected', label: 'WhatsApp gateway: not connected', note: 'WhatsApp is switched off.' }))).toMatchObject({ state: 'not_connected', note: 'WhatsApp is switched off.' });
    expect(parseGateway({ state: 'restarting' })).toMatchObject({ state: 'unknown' });
    expect(parseGateway(null)).toBeNull();
  });
});

describe('Log status (acceptance 5)', () => {
  it('reads the service, the cut-off, whether it is final, and who is behind first', () => {
    const status = parseLogStatus(logStatusJson());
    expect(status).toMatchObject({ date: DAY, slot: 'morning', cutoff: '17:00', is_final: false });
    expect(status.status?.counts).toEqual({ logged: 4, open: 2, never: 1, auto: 1, total: 8 });
    expect(status.status?.attendants.map((row) => row.name)).toEqual(['Test Board Attendant', 'Test Attendant Two', 'Test Attendant One', 'Test Attendant Four']);
    expect(status.status?.attendants[0]).toMatchObject({ id: null, staff_id: null, logged: 0, total: 2 });
    expect(status.status?.attendants[0].rooms).toEqual([
      { room_no: '105', state: 'never', visit_id: null },
      { room_no: '106', state: 'auto', visit_id: 516 },
    ]);
  });

  it('a day whose room list is not available has no status', () => {
    const status = parseLogStatus({ date: DAY, slot: 'evening', cutoff: '22:00', is_final: true, status: null });
    expect(status).toMatchObject({ slot: 'evening', is_final: true, status: null });
  });
});

describe('the reports (acceptance 6)', () => {
  it('read the notice, the address, and the summary only when the answer has one', () => {
    const housekeeping = parseReports('housekeeping', housekeepingReportJson());
    expect(housekeeping).toMatchObject({ moved: true, command_url: COMMAND_URL });
    expect(housekeeping.report).toMatchObject({ kind: 'housekeeping', totals: { done: 12, dnd: 2, refused: 1 } });
    const minibar = parseReports('minibar', minibarReportJson());
    expect(minibar.report).toMatchObject({ kind: 'minibar', from: DAY, to: DAY, room: null, total: 13, second_refills: 1 });
    // The portal lists what a second refill handed out as a map of the item's label to its count.
    expect(minibar.report?.kind === 'minibar' ? minibar.report.second_list[0].items : null).toEqual([{ label: 'Chips', qty: 1 }]);
    const { report, ...withoutReport } = housekeepingReportJson();
    expect(parseReports('housekeeping', withoutReport).report).toBeNull();
    expect(parseReports('minibar', { moved: true, command_url: null })).toEqual({ moved: true, command_url: null, report: null });
  });

  it('reads the items of each second refill from the map of label to count, and only what went out', () => {
    // The fixture's overrides sit beside `report`, so the list goes inside it.
    const raw = minibarReportJson({
      report: {
        ...(minibarReportJson().report as object),
        second_list: [
          { date: DAY, id: '101', label: 'Room 101', items: { Chips: 1, Soda: 2 }, total: 3, by: null, at: null },
          // A list of {label, qty} is read too; a count of nothing is left out.
          { date: DAY, id: '102', label: 'Room 102', items: [{ label: 'Water', qty: 1 }, { label: 'Juice', qty: 0 }], total: 1, by: null, at: null },
          // Nothing went out, in either shape; a value that is not a map at all is nothing.
          { date: DAY, id: '103', label: 'Room 103', items: {}, total: 0, by: null, at: null },
          { date: DAY, id: '104', label: 'Room 104', items: [], total: 0, by: null, at: null },
          { date: DAY, id: '105', label: 'Room 105', items: 'Chips', total: 0, by: null, at: null },
        ],
      },
    });
    const report = parseReports('minibar', raw).report;
    expect(report?.kind === 'minibar' ? report.second_list.map((refill) => refill.items) : null).toEqual([
      [
        { label: 'Chips', qty: 1 },
        { label: 'Soda', qty: 2 },
      ],
      [{ label: 'Water', qty: 1 }],
      [],
      [],
      [],
    ]);
  });

  it('opens only a web address', () => {
    expect(safeCommandUrl(COMMAND_URL)).toBe(COMMAND_URL);
    expect(safeCommandUrl('https://hk-command.test/reports')).toBe('https://hk-command.test/reports');
    expect(safeCommandUrl('javascript:alert(1)')).toBeNull();
    expect(safeCommandUrl('file:///etc/passwd')).toBeNull();
    expect(safeCommandUrl('hk-command.test')).toBeNull();
    expect(safeCommandUrl(null)).toBeNull();
  });

  it('a range is at most 31 days, both ends counted, and never ends before it starts', () => {
    expect(reportRangeError({ from: '2026-11-01', to: '2026-11-01' })).toBeNull();
    expect(reportRangeError({ from: '2026-11-01', to: '2026-11-30' })).toBeNull();
    expect(reportRangeError({ from: '2026-11-01', to: '2026-12-01' })).toBeNull();
    expect(reportRangeError({ from: '2026-11-01', to: '2026-12-02' })).toBe('A report covers at most 31 days.');
    expect(reportRangeError({ from: '2026-11-05', to: '2026-11-01' })).toBe('The start must be on or before the end.');
    expect(reportRangeError({ from: '2026-02-30', to: '2026-03-01' })).toBe('Pick both dates.');
  });

  it('the range form asks for both ends or neither: neither is the service day', () => {
    expect(reportDraftError({ from: null, to: null })).toBeNull();
    expect(reportDraftError({ from: '2026-11-24', to: null })).toBe('Pick both dates.');
    expect(reportDraftError({ from: null, to: '2026-11-24' })).toBe('Pick both dates.');
    expect(reportDraftError({ from: '2026-11-01', to: '2026-12-02' })).toBe('A report covers at most 31 days.');
  });

  it('writes an item key as words when the report sends no label', () => {
    expect(humanizeKey('water_bottle')).toBe('Water bottle');
    expect(humanizeKey('soda')).toBe('Soda');
    expect(humanizeKey('')).toBe('');
  });
});

describe('small readers', () => {
  it('name a room status by the code the TV board uses', () => {
    expect(roomStatusLabel('OCC')).toBe('Occupied');
    expect(roomStatusLabel('BTB')).toBe('Back-to-back');
    expect(roomStatusLabel('VAC')).toBe('Vacant');
    expect(roomStatusLabel(null)).toBeNull();
    expect(roomStatusLabel('XYZ')).toBeNull();
  });

  it('every admin key starts with the root the manifest makes stale', () => {
    const all = [
      keys.dashboardKey(null),
      keys.dashboardKey(DAY),
      keys.roomsKey(),
      keys.attendantsKey(),
      keys.gatewayKey(),
      keys.editorKey(501),
      keys.editorKey('501'),
      keys.logStatusKey(DAY, 'morning'),
      keys.logStatusKey(null, null),
      keys.reportKey('housekeeping', { from: DAY, to: DAY, room: null }),
      keys.reportKey('minibar', { from: DAY, to: DAY, room: '101' }),
    ];
    for (const key of all) expect(key.slice(0, 2)).toEqual(keys.adminRoot());
    // The root is the core's: the manifest's onNotice makes it stale on a visit notice.
    expect(keys.adminRoot()).toEqual(['hk', 'admin']);
    expect(keys.editorKey('501')).toEqual(keys.editorKey(501));
  });
});
