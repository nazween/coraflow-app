/**
 * The mappers of the module: the bootstrap, the board, a record, the day log and the sheet, read tolerantly from the website's JSON
 * (key names kept, `[]` where PHP has an empty map, a row that does not fit dropped, an unknown status kept).
 */
import {
  isFieldKind,
  parseBoard,
  parseBootstrap,
  parseDayLog,
  parseEvaluation,
  parseRecord,
  parseSaveResult,
  parseSheet,
} from '../schemas';
import { COOK, FORMS, OUTLETS, rawBoard, rawEntry, rawRecord, rawRecordAnswer, rawSlot, rawTile } from '../board/testing/fixtures';

const bootstrapRaw = (overrides: Record<string, unknown> = {}) => ({
  me: { id: COOK.id, name: COOK.name, is_admin: false, can_verify: true, forms: ['temp_log'], outlets: [2] },
  outlets: OUTLETS,
  forms: FORMS,
  unit_types: { chiller: 'Chiller' },
  services: { lunch: 'Lunch' },
  today: '2026-11-22',
  ...overrides,
});

describe('parseBootstrap', () => {
  it('reads the person, the outlets, every form and the two label maps', () => {
    const bootstrap = parseBootstrap(bootstrapRaw());
    expect(bootstrap?.me).toEqual({ id: COOK.id, name: COOK.name, is_admin: false, can_verify: true, forms: ['temp_log'], outlets: [2] });
    expect(bootstrap?.outlets).toEqual(OUTLETS);
    expect(Object.keys(bootstrap?.forms ?? {})).toEqual(Object.keys(FORMS));
    expect(bootstrap?.unit_types).toEqual({ chiller: 'Chiller' });
    expect(bootstrap?.services).toEqual({ lunch: 'Lunch' });
    expect(bootstrap?.today).toBe('2026-11-22');
  });

  it('keeps null outlets as "every outlet"', () => {
    expect(parseBootstrap(bootstrapRaw({ me: { id: 1, name: 'x', is_admin: true, can_verify: true, forms: [], outlets: null } }))?.me.outlets).toBeNull();
  });

  it('reads PHP\'s empty list as an empty map, and a form with no schedule as one', () => {
    const bootstrap = parseBootstrap(bootstrapRaw({ unit_types: [], services: [] }));
    expect(bootstrap?.unit_types).toEqual({});
    expect(bootstrap?.services).toEqual({});
    // "As needed": the website sends `schedule: []`.
    expect(bootstrap?.forms.thawing.schedule).toEqual({});
    expect(bootstrap?.forms.temp_log.schedule).toEqual({ times: ['06:00', '14:00', '22:00'] });
    expect(bootstrap?.forms.personal_hygiene.schedule).toEqual({ count: 'roster' });
  });

  it('reads every field of a form with its kind, unit, limits of use and options', () => {
    const forms = parseBootstrap(bootstrapRaw())?.forms ?? {};
    const temp = forms.temp_log.fields.find((field) => field.name === 'actual_temp');
    expect(temp).toMatchObject({ type: 'number', unit: '°C', step: 0.1, required: true, label: 'Actual (INT)' });
    expect(forms.temp_log.fields[0]).toMatchObject({ type: 'time', now: true });
    expect(forms.cooking.fields.find((field) => field.name === 'kind')?.options).toEqual({ cook: 'Cook', reheat: 'Reheat' });
    expect(forms.dishwasher_temp.fields.find((field) => field.name === 'wash_temp')?.when).toBe('has_display');
    expect(forms.thawing.fields.find((field) => field.name === 'defrosted_temp')?.fill).toBe('later');
  });

  it('keeps every kind the website defines, and knows them all', () => {
    const kinds = new Set(Object.values(parseBootstrap(bootstrapRaw())?.forms ?? {}).flatMap((form) => form.fields.map((field) => field.type)));
    expect([...kinds].sort()).toEqual(['bool', 'checklist', 'date', 'number', 'select', 'staff', 'text', 'time']);
    for (const kind of kinds) expect(isFieldKind(kind)).toBe(true);
    expect(isFieldKind('signature')).toBe(false);
  });

  it('keeps a field kind it does not know, and leaves out a form or a field that cannot be read', () => {
    const forms = {
      ...FORMS,
      odd: { ...FORMS.temp_log, type: 'odd', fields: [{ name: 'sig', label: 'Signature', type: 'signature' }, { label: 'No name' }] },
      broken: 'not a form',
    };
    const parsed = parseBootstrap(bootstrapRaw({ forms }));
    expect(parsed?.forms.odd.fields).toEqual([expect.objectContaining({ name: 'sig', type: 'signature', required: false })]);
    expect(parsed?.forms.broken).toBeUndefined();
  });

  it('is null for an answer that is not a bootstrap', () => {
    expect(parseBootstrap(null)).toBeNull();
    expect(parseBootstrap({ outlets: [] })).toBeNull();
  });
});

describe('parseBoard', () => {
  it('reads the tiles with their slots, lines and record, the checklist, the staff and the service times', () => {
    const board = parseBoard(
      rawBoard({
        tiles: [
          rawTile({
            record: rawRecord({ id: 501, status: 'submitted', submitted_by: 'Test Cook' }),
            slots: [rawSlot({ status: 'ok', entry_id: 11 }), rawSlot({ label: '2nd check', time: '14:00', status: 'overdue' })],
            entries: [rawEntry()],
            state: 'overdue',
          }),
        ],
      }),
    );
    expect(board?.today).toBeTruthy();
    expect(board?.now).toBe('14:05');
    const [tile] = board?.tiles ?? [];
    expect(tile).toMatchObject({ key: 'temp_log:u7', form: 'temp_log', unit_id: 7, service: null, state: 'overdue', can_enter: true, as_needed: false });
    expect(tile.record).toEqual({ id: 501, status: 'submitted', verified_by: null, verified_at: null, submitted_by: 'Test Cook', reject_reason: null });
    expect(tile.slots.map((slot) => [slot.label, slot.status, slot.entry_id])).toEqual([['1st check', 'ok', 11], ['2nd check', 'overdue', null]]);
    expect(tile.entries[0]).toMatchObject({ id: 11, flag: 'ok', by: COOK.name, by_id: COOK.id, check_time: '06:05', summary: '4.5° · 3.5°' });
    expect(board?.checklist[1]).toEqual({ id: 2, name: 'Test oven', frequency: 'W', due: false });
    expect(board?.staff).toEqual([{ id: 5, name: 'Test Cook One' }, { id: 6, name: 'Test Cook Two' }]);
    expect(board?.service_times).toEqual({ breakfast: '06:30', lunch: '12:00', dinner: '18:30' });
  });

  it('reads a line with no values (PHP sends []) as an empty map', () => {
    const board = parseBoard(rawBoard({ tiles: [rawTile({ entries: [rawEntry({ data: [] })] })] }));
    expect(board?.tiles[0].entries[0].data).toEqual({});
  });

  it('drops a tile or a line that does not fit instead of failing the board, and keeps a status it does not know', () => {
    const board = parseBoard(
      rawBoard({
        tiles: [rawTile({ key: 'a', state: 'paused' }), { form: 'no key' }, 'nonsense', rawTile({ key: 'b', entries: [rawEntry(), { flag: 'ok' }] })],
      }),
    );
    expect(board?.tiles.map((tile) => tile.key)).toEqual(['a', 'b']);
    expect(board?.tiles[0].state).toBe('paused');
    expect(board?.tiles[1].entries).toHaveLength(1);
  });

  it('reads an empty service-times list as an empty map', () => {
    expect(parseBoard(rawBoard({ service_times: [] }))?.service_times).toEqual({});
  });

  it('is null for an answer that is not a board', () => {
    expect(parseBoard('x')).toBeNull();
    expect(parseBoard([])).toBeNull();
  });
});

describe('parseRecord', () => {
  it('reads the record, its lines, its history and what the person may do', () => {
    const answer = parseRecord(rawRecordAnswer({ can_verify: true, can_reopen: true, record: { status: 'submitted', submitted_by: 'Test Cook' } }));
    expect(answer?.record).toMatchObject({ id: 501, status: 'submitted', form: 'temp_log', unit: 'Test Chiller 1', outlet: 'Test Kitchen', service: null });
    expect(answer?.entries).toHaveLength(1);
    expect(answer?.history.map((step) => step.action)).toEqual(['created', 'entry_added']);
    expect(answer?.history[1]).toEqual({ action: 'entry_added', by: 'Test Cook', at: '22 Nov 06:07', entry_id: 11, lines: ['4.5° · 3.5°'] });
    expect(answer).toMatchObject({ can_verify: true, can_reopen: true, can_submit: true });
  });

  it('says no to a flag that is missing', () => {
    const raw = rawRecordAnswer();
    delete raw.can_verify;
    delete raw.can_reopen;
    expect(parseRecord(raw)).toMatchObject({ can_verify: false, can_reopen: false });
  });

  it('is null for an answer with no record', () => {
    expect(parseRecord({ entries: [] })).toBeNull();
  });
});

describe('parseDayLog', () => {
  const row = (overrides: Record<string, unknown> = {}) => ({
    ...rawEntry(),
    record_id: 501,
    title: 'Test Chiller 1',
    subtitle: 'Chiller / freezer temperature',
    ref: 'FSMS_REC_08.B',
    sort: '2026-11-22 06:07:00',
    ...overrides,
  });

  it('reads the rows with their record, title and reference', () => {
    const log = parseDayLog({ rows: [row(), row({ id: 12, record_id: 502, title: 'Lunch · Cooking' })] });
    expect(log?.rows.map((item) => [item.id, item.record_id, item.title])).toEqual([[11, 501, 'Test Chiller 1'], [12, 502, 'Lunch · Cooking']]);
    expect(log?.rows[0]).toMatchObject({ ref: 'FSMS_REC_08.B', entered_at: '06:07', by: COOK.name });
  });

  it('drops a row with no record and reads no rows as an empty list', () => {
    expect(parseDayLog({ rows: [row(), { id: 3, flag: 'ok' }] })?.rows).toHaveLength(1);
    expect(parseDayLog({ rows: [] })?.rows).toEqual([]);
    expect(parseDayLog({})?.rows).toEqual([]);
  });
});

describe('parseSheet', () => {
  const raw = (overrides: Record<string, unknown> = {}) => ({
    sheet: {
      title: 'Test Chiller 1',
      form: FORMS.temp_log,
      fields: FORMS.temp_log.fields,
      outlet: 'Test Kitchen',
      month: 'November 2026',
      rows: [
        { date: '2026-11-21', day: 21, slots: [rawSlot({ status: 'ok', entry_id: 11 })], entries: [rawEntry()], record: rawRecord(), future: false },
        { date: '2026-11-22', day: 22, slots: [], entries: [], record: null, future: true },
      ],
      slot_labels: ['1st check', '2nd check'],
      slot_times: ['06:00', '14:00'],
      ...overrides,
    },
  });

  it('reads the title, the month, the checks and the days', () => {
    const sheet = parseSheet(raw());
    expect(sheet).toMatchObject({ title: 'Test Chiller 1', outlet: 'Test Kitchen', month: 'November 2026', slot_labels: ['1st check', '2nd check'], slot_times: ['06:00', '14:00'] });
    expect(sheet?.fields.map((field) => field.name)).toEqual(['check_time', 'display_temp', 'actual_temp']);
    expect(sheet?.rows.map((day) => [day.date, day.day, day.future])).toEqual([['2026-11-21', 21, false], ['2026-11-22', 22, true]]);
    expect(sheet?.rows[0].entries[0].id).toBe(11);
    expect(sheet?.rows[0].record?.status).toBe('open');
  });

  it('keeps a check time that is missing as null', () => {
    expect(parseSheet(raw({ slot_labels: ['Today'], slot_times: [null] }))?.slot_times).toEqual([null]);
  });

  it('is null for an answer with no sheet', () => {
    expect(parseSheet({})).toBeNull();
  });
});

describe('parseEvaluation and parseSaveResult', () => {
  it('reads the flag, the lines and the blocking sentence', () => {
    expect(parseEvaluation({ flag: 'deviation', messages: ['Too warm'], blocking: null })).toEqual({ flag: 'deviation', messages: ['Too warm'], blocking: null });
    expect(parseEvaluation({ flag: 'ok', messages: [], blocking: 'Enter the ice point reading.' })?.blocking).toBe('Enter the ice point reading.');
    expect(parseEvaluation('nope')).toBeNull();
  });

  it('reads a saved line, and one that changed nothing', () => {
    expect(parseSaveResult({ entry_id: 12, record_id: 501, flag: 'warning', messages: [] })).toEqual({ entry_id: 12, record_id: 501, flag: 'warning', messages: [], unchanged: false });
    expect(parseSaveResult({ entry_id: 12, record_id: 501, flag: 'ok', unchanged: true })?.unchanged).toBe(true);
    expect(parseSaveResult({})).toMatchObject({ entry_id: null, unchanged: false });
  });
});
