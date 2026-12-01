import { createRegistry } from '@/lib/modules';

import { fsmsKeys, fsmsNoticeKeys, recordNoticeKeys, settingsNoticeKeys } from '../keys';
import manifest from '../module';
import { ENTRY_SAVE_KIND } from '../outbox';

const registry = createRegistry([manifest], { strict: true });

describe('the food safety manifest', () => {
  it('has the identity the plan gives it, and passes the registry in strict mode', () => {
    expect(manifest).toMatchObject({
      id: 'fsms',
      title: 'Food safety',
      group: 'operations',
      entry: '/m/fsms',
      menuCap: 'fsms.menu',
      persist: true,
    });
    expect(registry.issues).toEqual([]);
  });

  it('is a launcher tile for a person who holds fsms.menu, and only for them', () => {
    expect(registry.visibleModules(['fsms.access', 'fsms.menu']).map((module) => module.id)).toEqual(['fsms']);
    expect(registry.visibleModules(['fsms.access'])).toEqual([]);
  });

  it('is saved to disk: the board and the bootstrap show with no connection', () => {
    expect(registry.noPersistModules()).toEqual([]);
  });

  it("maps the website's pages to the screens", () => {
    expect(registry.resolveWebUrl('/fsms')).toBe('/m/fsms');
    expect(registry.resolveWebUrl('/fsms/reports')).toBe('/m/fsms/reports');
    expect(registry.resolveWebUrl('/fsms/settings')).toBe('/m/fsms/settings');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/fsms')).toBe('/m/fsms');
  });

  it('has one outbox kind, entry.save, with both handlers', () => {
    expect(ENTRY_SAVE_KIND).toBe('entry.save');
    expect(Object.keys(manifest.outbox ?? {})).toEqual(['entry.save']);
    expect(registry.outboxHandler('fsms', 'entry.save')?.onDone).toBeDefined();
    expect(registry.outboxHandler('fsms', 'entry.save')?.onRejected).toBeDefined();
  });

  it('declares no quick action, tab or inbox section: Home draws no food safety card', () => {
    expect(manifest.quickAction).toBeUndefined();
    expect(manifest.tab).toBeUndefined();
    expect(manifest.inbox).toBeUndefined();
  });
});

describe('a change notice', () => {
  const notice = (entity: string, action = 'updated', id: number | null = 12) => ({ module: 'fsms', entity, id, action, version: 5 });

  it('about a line or a record makes the board, the record, the day log and the sheet stale (and the report)', () => {
    const wanted = [['fsms', 'board'], ['fsms', 'record'], ['fsms', 'day_log'], ['fsms', 'sheet'], ['fsms', 'report']];
    for (const action of ['created', 'updated', 'submitted', 'verified', 'rejected', 'reopened', 'deleted']) {
      expect(registry.noticeKeys(notice('record', action))).toEqual(wanted);
    }
    expect(recordNoticeKeys()).toEqual(wanted);
  });

  it('about the settings makes the bootstrap and the settings and access lists stale', () => {
    const wanted = [['fsms', 'bootstrap'], ['fsms', 'settings'], ['fsms', 'access']];
    expect(registry.noticeKeys(notice('settings', 'updated', null))).toEqual(wanted);
    expect(settingsNoticeKeys()).toEqual(wanted);
  });

  it('about anything else makes both stale', () => {
    expect(fsmsNoticeKeys({ entity: 'something_new' })).toEqual([...recordNoticeKeys(), ...settingsNoticeKeys()]);
  });

  it('never moves Home or the Inbox counts: no number of either is made from food safety', () => {
    for (const entity of ['record', 'settings', 'other']) {
      const keys = registry.noticeKeys(notice(entity));
      expect(keys).not.toContainEqual(['home', 'summary']);
      expect(keys).not.toContainEqual(['notification', 'counts']);
    }
  });

  it('matches the keys the queries are declared with', () => {
    expect(fsmsKeys.board(2, '2026-11-22').slice(0, 2)).toEqual(['fsms', 'board']);
    expect(fsmsKeys.record('501')).toEqual(['fsms', 'record', 501]);
    expect(fsmsKeys.dayLog(2, '2026-11-22').slice(0, 2)).toEqual(['fsms', 'day_log']);
    expect(fsmsKeys.sheet(2, 'temp_log:u7', '2026-11').slice(0, 2)).toEqual(['fsms', 'sheet']);
    expect(fsmsKeys.bootstrap()).toEqual(['fsms', 'bootstrap']);
    expect(fsmsKeys.settings()).toEqual(['fsms', 'settings']);
    expect(fsmsKeys.access()).toEqual(['fsms', 'access']);
    expect(fsmsKeys.report(2, '2026-11').slice(0, 2)).toEqual(['fsms', 'report']);
  });
});
