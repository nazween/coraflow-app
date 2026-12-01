/**
 * The words of the board: every status the server sends has an icon and a word, the tiles' text, the strip's numbers, the groups,
 * what a line still on the phone holds, and the dates of the board (days, periods, display text of the server).
 */
import { clampToToday, clock, dayLabel, monthOf, periodLabel, periodStart, stepDay, wallText } from '../board/dates';
import {
  GROUPS,
  checksDone,
  cleanedToday,
  countBoard,
  groupTiles,
  openSlotOf,
  queuedLineWords,
  serviceTimeRows,
  staffNames,
  tileText,
} from '../board/format';
import { flagLook, formIcon, historyLook, isLocked, recordLook, sentenceCase, stateLook, tileLook } from '../board/status';
import { parseBoard, parseBootstrap, type FormDef } from '../schemas';
import { FORMS, rawBoard, rawEntry, rawRecord, rawSlot, rawTile } from '../board/testing/fixtures';

const tileOf = (overrides: Record<string, unknown> = {}) => {
  const board = parseBoard(rawBoard({ tiles: [rawTile(overrides)] }));
  return (board?.tiles ?? [])[0];
};

describe('statuses: an icon and a word, never colour alone', () => {
  it.each([
    ['ok', 'Done'],
    ['warning', 'Outside target'],
    ['deviation', 'Deviation'],
    ['due', 'Due now'],
    ['overdue', 'Overdue'],
    ['missed', 'Missed'],
    ['upcoming', 'Later'],
    ['none', 'Nothing yet'],
  ])('says %s as "%s", with an icon', (state, label) => {
    const look = stateLook(state);
    expect(look.label).toBe(label);
    expect(look.icon).toBeTruthy();
  });

  it('says a record status in its own words', () => {
    expect(recordLook('open').label).toBe('Open');
    expect(recordLook('submitted').label).toBe('Waiting for verification');
    expect(recordLook('verified').label).toBe('Verified');
    expect(recordLook('rejected').label).toBe('Sent back');
  });

  it('says the flag of a line as "In limit", not "Done"', () => {
    expect(flagLook('ok').label).toBe('In limit');
    expect(flagLook('warning').label).toBe('Outside target');
    expect(flagLook('deviation').label).toBe('Deviation');
  });

  it('shows a status it does not know with its own word, never hides it', () => {
    expect(stateLook('on_hold')).toMatchObject({ label: 'On hold', tone: 'grey' });
    expect(recordLook('archived').label).toBe('Archived');
    expect(sentenceCase('entry_added')).toBe('Entry added');
    expect(sentenceCase('')).toBe('Unknown');
  });

  it('shows the record on a tile when the record is locked or sent back, else the tile state', () => {
    expect(tileLook(tileOf({ record: rawRecord({ status: 'verified' }), state: 'ok' })).label).toBe('Verified');
    expect(tileLook(tileOf({ record: rawRecord({ status: 'submitted' }), state: 'ok' })).label).toBe('Waiting for verification');
    expect(tileLook(tileOf({ record: rawRecord({ status: 'rejected' }), state: 'due' })).label).toBe('Sent back');
    expect(tileLook(tileOf({ record: rawRecord({ status: 'open' }), state: 'overdue' })).label).toBe('Overdue');
    expect(tileLook(tileOf({ record: null, state: 'deviation' })).label).toBe('Deviation');
  });

  it('knows a locked record, a history step and the icon of a form', () => {
    expect(isLocked('submitted')).toBe(true);
    expect(isLocked('verified')).toBe(true);
    expect(isLocked('open')).toBe(false);
    expect(isLocked(null)).toBe(false);
    expect(historyLook('entry_updated').label).toBe('Line changed');
    expect(historyLook('reopened').label).toBe('Reopened');
    expect(historyLook('something_else').label).toBe('Something else');
    expect(formIcon('thermo')).toBeTruthy();
    expect(formIcon('unheard_of')).toBe('clip');
  });
});

describe('the words of a tile', () => {
  it('says the last reading, who took it, and the progress through the checks', () => {
    const tile = tileOf({
      slots: [rawSlot({ status: 'ok', entry_id: 11 }), rawSlot({ label: '2nd check', time: '14:00', status: 'due' })],
      entries: [rawEntry()],
    });
    expect(tileText(tile)).toEqual({
      big: '4.5° · 3.5°',
      hasReading: true,
      meta: '1st check · Test Cook at 06:05',
      progress: '1 of 2 checks done',
      next: 'Log: 2nd check at 14:00',
    });
  });

  it('says what is expected first when nothing was recorded', () => {
    expect(tileText(tileOf())).toMatchObject({ big: 'No reading yet', hasReading: false, meta: 'First check due 06:00', progress: '0 of 2 checks done' });
    const service = tileOf({ key: 'cooking:slunch', service: 'lunch', slots: [rawSlot({ label: '1st item', time: null })] });
    expect(tileText(service, { lunch: '12:00' }).meta).toBe('Due from 12:00');
    expect(tileText(tileOf({ cadence: 'week', slots: [rawSlot({ time: null })] })).meta).toBe('Due this week');
    expect(tileText(tileOf({ cadence: 'month', slots: [rawSlot({ time: null })] })).meta).toBe('Due this month');
    expect(tileText(tileOf({ cadence: 'day', slots: [rawSlot({ time: null })] })).meta).toBe('Due today');
  });

  it('says a form with no schedule has lines, not checks', () => {
    expect(tileText(tileOf({ slots: [], as_needed: true }))).toMatchObject({ big: 'Nothing recorded', meta: 'Add a line for each batch', progress: null, next: null });
    expect(tileText(tileOf({ slots: [], as_needed: true, entries: [rawEntry()] })).progress).toBe('1 line');
    expect(tileText(tileOf({ slots: [], as_needed: true, entries: [rawEntry(), rawEntry({ id: 12 })] })).progress).toBe('2 lines');
  });

  it('says a late line was entered late, and offers no next check on a locked record', () => {
    expect(tileText(tileOf({ entries: [rawEntry({ is_late: true })] })).meta).toContain('entered late');
    expect(tileText(tileOf({ record: rawRecord({ status: 'submitted' }) })).next).toBeNull();
  });

  it('offers the first check that is overdue or due, else the next one to come', () => {
    expect(openSlotOf(tileOf({ slots: [rawSlot({ status: 'ok', entry_id: 1 }), rawSlot({ label: 'B', status: 'overdue' }), rawSlot({ label: 'C', status: 'due' })] }))?.label).toBe('B');
    expect(openSlotOf(tileOf({ slots: [rawSlot({ status: 'ok', entry_id: 1 }), rawSlot({ label: 'C', status: 'upcoming' })] }))?.label).toBe('C');
    expect(openSlotOf(tileOf({ slots: [rawSlot({ status: 'ok', entry_id: 1 })] }))).toBeNull();
    expect(checksDone(tileOf({ slots: [rawSlot({ status: 'ok', entry_id: 1 }), rawSlot()] }))).toBe(1);
  });
});

describe('the strip and the sections', () => {
  const tiles = (parseBoard(
    rawBoard({
      tiles: [
        rawTile({
          key: 'a',
          slots: [rawSlot({ status: 'ok', entry_id: 11 }), rawSlot({ status: 'overdue' }), rawSlot({ status: 'due' }), rawSlot({ status: 'missed' }), rawSlot({ status: 'upcoming' })],
          entries: [rawEntry({ flag: 'deviation' })],
        }),
        rawTile({ key: 'b', group: 'Service', slots: [], entries: [rawEntry({ id: 20, flag: 'deviation' }), rawEntry({ id: 21 })] }),
        rawTile({ key: 'c', group: 'Brand new group', slots: [] }),
      ],
    }),
  )?.tiles ?? []);

  it('counts missed, due now, deviations and checks done out of checks expected', () => {
    expect(countBoard(tiles)).toEqual({ missed: 2, due: 1, deviations: 2, done: 1, expected: 5 });
  });

  it('puts the tiles in the website\'s sections, then any section it does not know', () => {
    expect(groupTiles(tiles).map((group) => group.title)).toEqual(['Chillers and freezers', 'Service', 'Brand new group']);
    expect(GROUPS).toEqual(['Chillers and freezers', 'Stores and machines', 'Service', 'Kitchen daily', 'Weekly and monthly']);
  });

  it('lists the areas a line of today ticked', () => {
    const checklist = parseBoard(
      rawBoard({ tiles: [rawTile({ key: 'cleaning_checklist', form: 'cleaning_checklist', entries: [rawEntry({ data: { check_time: '09:00', items: [1, 3] } })] })] }),
    )?.tiles ?? [];
    expect([...cleanedToday(checklist)].sort()).toEqual([1, 3]);
    expect(cleanedToday(tiles).size).toBe(0);
  });

  it('lists the team in order and the service times in the order of the day', () => {
    const board = parseBoard(rawBoard({ staff: [{ id: 1, name: 'Test Cook One' }, { id: 2, name: '  ' }, { id: 3, name: 'Test Cook Two' }] }));
    expect(staffNames(board as NonNullable<typeof board>)).toEqual(['Test Cook One', 'Test Cook Two']);
    expect(serviceTimeRows({ dinner: '18:30', breakfast: '06:30', brunch: '10:00:00' }, { breakfast: 'Breakfast', dinner: 'Dinner' })).toEqual([
      { key: 'breakfast', label: 'Breakfast', time: '06:30' },
      { key: 'dinner', label: 'Dinner', time: '18:30' },
      { key: 'brunch', label: 'Brunch', time: '10:00' },
    ]);
  });
});

describe('what a line still on the phone holds', () => {
  const forms =
    parseBootstrap({ me: { id: 1, name: 'Test Cook', is_admin: false, can_verify: false, forms: [], outlets: null }, outlets: [], forms: FORMS, unit_types: [], services: [], today: '2026-11-22' })?.forms ??
    ({} as Record<string, FormDef>);
  const anyTile = { has_display: null };

  it('is said in words: each field that has a value with its label; an empty field is left out', () => {
    expect(queuedLineWords(forms.temp_log, anyTile, { check_time: '14:05', display_temp: '', actual_temp: '4.5' })).toEqual(['Check done at: 14:05', 'Actual (INT): 4.5 °C']);
    expect(queuedLineWords(forms.temp_log, anyTile, {})).toEqual([]);
  });

  it('names a choice by its word and a team member by name, and says nothing for a tick that is off', () => {
    const staff = [{ id: 5, name: 'Test Cook One' }, { id: 6, name: 'Test Cook Two' }];
    expect(queuedLineWords(forms.personal_hygiene, anyTile, { check_time: '09:00', member: 6, h1: true, h2: false }, staff)).toEqual([
      'Check done at: 09:00',
      'Team member: Test Cook Two',
      'Clean uniform: ticked',
    ]);
    expect(queuedLineWords(forms.thawing, anyTile, { food: 'Test fish', method: 'chiller', expiry: '2026-12-01', out_time: '09:00:00', out_temp: -18, defrosted_temp: '' })).toEqual([
      'Food: Test fish',
      'Original expiry: 2026-12-01',
      'Method: Thawing chiller',
      'Out of the freezer at: 09:00',
      'Temperature out of the freezer: -18 °C',
    ]);
    // A team member who is not on the list any more is still said, by number.
    expect(queuedLineWords(forms.personal_hygiene, anyTile, { member: 99, h1: false, h2: false }, staff)).toEqual(['Team member: 99']);
  });

  it('counts the areas of a checklist', () => {
    expect(queuedLineWords(forms.cleaning_checklist, anyTile, { check_time: '09:00', items: [1, 3] })).toEqual(['Checked at: 09:00', 'Areas cleaned: 2 areas']);
    expect(queuedLineWords(forms.cleaning_checklist, anyTile, { check_time: '09:00', items: [1] })).toEqual(['Checked at: 09:00', 'Areas cleaned: 1 area']);
  });

  it('follows the equipment: a dishwasher with a display has the fields of a machine with one', () => {
    const data = { check_time: '10:00', wash_temp: '62', rinse_temp: '85', surface_temp: '' };
    expect(queuedLineWords(forms.dishwasher_temp, { has_display: false }, data)).toEqual(['Check done at: 10:00']);
    expect(queuedLineWords(forms.dishwasher_temp, { has_display: true }, data)).toEqual(['Check done at: 10:00', 'Wash: 62 °C', 'Final rinse: 85 °C']);
  });
});

describe('the dates of the board', () => {
  it('steps by days and never goes beyond today', () => {
    expect(stepDay('2026-11-22', -1)).toBe('2026-11-21');
    expect(stepDay('2026-11-30', 1)).toBe('2026-12-01');
    expect(stepDay('nonsense', 1)).toBe('nonsense');
    expect(clampToToday('2026-11-25', '2026-11-22')).toBe('2026-11-22');
    expect(clampToToday('2026-11-20', '2026-11-22')).toBe('2026-11-20');
    expect(clampToToday('nonsense', '2026-11-22')).toBe('2026-11-22');
  });

  it('names a day: Today, Yesterday, or the date', () => {
    expect(dayLabel('2026-11-22', '2026-11-22')).toBe('Today');
    expect(dayLabel('2026-11-21', '2026-11-22')).toBe('Yesterday');
    expect(dayLabel('2026-11-19', '2026-11-22')).toBe('Thu 19 Nov');
  });

  it('finds the period of a day: the Monday of its week, the first of its month', () => {
    expect(periodStart('day', '2026-11-22')).toBe('2026-11-22');
    expect(periodStart('service', '2026-11-22')).toBe('2026-11-22');
    expect(periodStart('week', '2026-11-22')).toBe('2026-11-16');
    expect(periodStart('week', '2026-11-16')).toBe('2026-11-16');
    expect(periodStart('month', '2026-11-22')).toBe('2026-11-01');
    expect(periodLabel('week', '2026-11-16')).toBe('Week of Mon 16 Nov');
    expect(periodLabel('month', '2026-11-01')).toBe('November 2026');
    expect(periodLabel('day', '2026-11-22')).toBe('Sun 22 Nov');
    expect(monthOf('2026-11-22')).toBe('2026-11');
  });

  it('reads the display text the server writes, and keeps what it cannot read', () => {
    expect(wallText('22 Nov 10:40')).toBe('22 Nov 10:40');
    expect(wallText('2026-11-22 10:40:11')).toBe('22 Nov 10:40');
    expect(wallText('2026-11-02T09:05:00+05:00')).toBe('2 Nov 09:05');
    expect(wallText(null)).toBe('');
    expect(clock('06:05:30')).toBe('06:05');
    expect(clock('06:05')).toBe('06:05');
    expect(clock(null)).toBe('');
  });
});
