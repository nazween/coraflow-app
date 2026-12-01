import { createRegistry } from '@/lib/modules';

import { INBOX_ROWS, InboxSection, inboxCount } from '../inbox';
import { afterWriteKeys, attendanceKeys, attendanceNoticeKeys, hrKey, newSheetKey, sheetKey, sheetsListKey } from '../keys';
import manifest from '../module';
import { SHEET_SAVE_KIND } from '../outbox';

const registry = createRegistry([manifest], { strict: true });

describe('the attendance manifest', () => {
  it('has the identity the plan gives it, and passes the registry in strict mode', () => {
    expect(manifest).toMatchObject({
      id: 'attendance',
      title: 'Attendance',
      group: 'everyday',
      entry: '/m/attendance',
      menuCap: 'attendance.menu',
      persist: false,
    });
    expect(registry.issues).toEqual([]);
  });

  it('is a launcher tile for a person who holds attendance.menu, and only for them', () => {
    expect(registry.visibleModules(['attendance.access', 'attendance.menu']).map((module) => module.id)).toEqual(['attendance']);
    expect(registry.visibleModules(['attendance.access'])).toEqual([]);
  });

  it('is never written to disk', () => {
    expect(registry.noPersistModules()).toEqual(['attendance']);
  });

  it("maps the website's pages to the screens, a fixed path before an id", () => {
    expect(registry.resolveWebUrl('/attendance-sheets')).toBe('/m/attendance');
    expect(registry.resolveWebUrl('/attendance-sheets/hr')).toBe('/m/attendance/hr');
    expect(registry.resolveWebUrl('/attendance-sheets/new')).toBe('/m/attendance/new');
    expect(registry.resolveWebUrl('/attendance-sheets/12')).toBe('/m/attendance/12');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/attendance-sheets/12')).toBe('/m/attendance/12');
  });

  it('has the one outbox kind, the autosave of a draft', () => {
    expect(SHEET_SAVE_KIND).toBe('sheet.save');
    expect(Object.keys(manifest.outbox ?? {})).toEqual(['sheet.save']);
    const handler = registry.outboxHandler('attendance', 'sheet.save');
    expect(handler?.onDone).toBeInstanceOf(Function);
    expect(handler?.onRejected).toBeInstanceOf(Function);
  });

  it('declares no quick action and no tab: Home draws its own cards from the server', () => {
    expect(manifest.quickAction).toBeUndefined();
    expect(manifest.tab).toBeUndefined();
  });
});

describe('what a notice makes stale', () => {
  const notice = { module: 'attendance', entity: 'sheet', id: 12, action: 'submitted', version: 4 };

  it('names the lists, the sheet, HR\'s list, the Inbox counts and Home\'s summary', () => {
    const wanted = [['attendance', 'list'], ['attendance', 'detail', 12], ['attendance', 'hr'], ['notification', 'counts'], ['inbox', 'counts'], ['home', 'summary']];
    expect(attendanceNoticeKeys(notice)).toEqual(wanted);
    expect(manifest.onNotice?.(notice)).toEqual(wanted);
    expect(registry.noticeKeys(notice)).toEqual(wanted);
  });

  it('turns a list-wide notice into every sheet', () => {
    expect(attendanceNoticeKeys({ ...notice, id: null, action: 'returned' })[1]).toEqual(['attendance', 'detail']);
  });

  it('reaches every query the module makes: TanStack matches a key by its prefix', () => {
    const wanted = attendanceNoticeKeys(notice);
    const reached = (key: readonly unknown[]) => wanted.some((candidate) => candidate.every((part, index) => JSON.stringify(part) === JSON.stringify(key[index])));
    expect(reached(sheetsListKey())).toBe(true);
    expect(reached(sheetKey(12))).toBe(true);
    expect(reached(sheetKey('12'))).toBe(true); // a route parameter and a notice's id give one key
    expect(reached(hrKey({ period: '2026-11-21', department: 'Test Kitchen' }))).toBe(true);
    // The new-sheet form is read again on every opening instead.
    expect(reached(newSheetKey(null))).toBe(false);
  });

  it('keeps every key under the module id', () => {
    expect(sheetsListKey()).toEqual(['attendance', 'list']);
    expect(sheetKey('12')).toEqual(['attendance', 'detail', 12]);
    expect(newSheetKey('TEST0021')).toEqual(['attendance', 'new', 'TEST0021']);
    expect(attendanceKeys.all()).toEqual(['attendance']);
  });

  it('marks the same things stale after a write of the person\'s own', () => {
    expect(afterWriteKeys(12)).toEqual([['attendance', 'list'], ['attendance', 'detail', 12], ['attendance', 'hr'], ['notification', 'counts'], ['inbox', 'counts'], ['home', 'summary']]);
    expect(afterWriteKeys().length).toBe(5);
  });
});

describe('the Inbox section "Attendance sheets"', () => {
  it('has the title, the capability and the component the plan gives it', () => {
    expect(manifest.inbox).toMatchObject({ title: 'Attendance sheets', cap: 'attendance.sign', component: InboxSection });
  });

  it('is shown only to a person who holds attendance.sign', () => {
    expect(registry.inboxSections(['attendance.sign']).map((section) => section.title)).toEqual(['Attendance sheets']);
    expect(registry.inboxSections(['attendance.access', 'attendance.hr'])).toEqual([]);
  });

  it('counts from attendance.to_sign, or from the module id when the merged counts are keyed by it, and is 0 when absent', () => {
    const count = manifest.inbox!.count;
    expect(count({ counts: { 'attendance.to_sign': 4 }, badge: 9, rows: [] })).toBe(4);
    expect(count({ counts: { attendance: 2 }, badge: 9, rows: [] })).toBe(2);
    expect(count({ counts: { 'attendance.to_sign': 3, attendance: 7 }, badge: 9, rows: [] })).toBe(3);
    expect(count({ counts: {}, badge: 9, rows: [] })).toBe(0);
    expect(count({ counts: { 'exit_pass.pending': 3 }, badge: 3, rows: [] })).toBe(0);
    expect(inboxCount({ counts: { 'attendance.to_sign': Number.NaN }, badge: 0, rows: [] })).toBe(0);
  });

  it('shows the first few sheets only', () => {
    expect(INBOX_ROWS).toBe(3);
  });
});
