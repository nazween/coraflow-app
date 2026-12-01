import { createRegistry } from '@/lib/modules';

import { ADMIN_ROOT, MINIBAR_ROOT, NOTES_ROOT, ROOMS_ROOT, hkKeys, hkNoticeKeys, notesKey, roomsKey } from '../keys';
import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });

describe('the housekeeping manifest', () => {
  it('has the identity the plan gives it, and passes the registry in strict mode', () => {
    expect(manifest).toMatchObject({
      id: 'hk',
      title: 'Housekeeping',
      group: 'operations',
      entry: '/m/hk',
      menuCap: 'hk.menu',
      persist: true,
    });
    expect(manifest.icon).toBe('hk');
    expect(registry.issues).toEqual([]);
  });

  it('is a launcher tile for a person who holds hk.menu, and only for them', () => {
    expect(registry.visibleModules(['hk.access', 'hk.menu']).map((module) => module.id)).toEqual(['hk']);
    expect(registry.visibleModules(['hk.access'])).toEqual([]);
  });

  it('is saved to disk: offline work is the point of the module', () => {
    expect(registry.noPersistModules()).toEqual([]);
  });

  it("maps the website's four pages to the screens", () => {
    expect(registry.resolveWebUrl('/housekeeping')).toBe('/m/hk');
    expect(registry.resolveWebUrl('/housekeeping/minibar')).toBe('/m/hk/minibar');
    expect(registry.resolveWebUrl('/housekeeping/admin')).toBe('/m/hk/admin');
    expect(registry.resolveWebUrl('/housekeeping/admin/log-status')).toBe('/m/hk/admin/log-status');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/housekeeping')).toBe('/m/hk');
  });

  it('keeps a log reminder\'s slot, and the log status date and slot, but only when they are valid', () => {
    expect(registry.resolveWebUrl('/housekeeping?remind=evening')).toBe('/m/hk?remind=evening');
    expect(registry.resolveWebUrl('/housekeeping?remind=lunch')).toBe('/m/hk');
    expect(registry.resolveWebUrl('/housekeeping/admin/log-status?date=2026-11-24&slot=morning')).toBe('/m/hk/admin/log-status?date=2026-11-24&slot=morning');
    expect(registry.resolveWebUrl('/housekeeping/admin/log-status?date=tomorrow&slot=x')).toBe('/m/hk/admin/log-status');
  });

  it('declares an outbox handler for every kind of the module, the Minibar\'s two included', () => {
    for (const kind of ['visit.in', 'visit.out', 'visit.autosave', 'visit.save', 'note.add', 'minibar.save', 'minibar.second']) {
      expect(registry.outboxHandler('hk', kind)).toEqual({ onDone: expect.any(Function), onRejected: expect.any(Function) });
    }
    expect(Object.keys(manifest.outbox ?? {}).sort()).toEqual(
      ['minibar.save', 'minibar.second', 'note.add', 'visit.autosave', 'visit.in', 'visit.out', 'visit.save'],
    );
    expect(registry.outboxHandler('hk', 'visit.delete')).toBeUndefined();
  });
});

describe('what a change notice makes stale', () => {
  const notice = (entity: string, id: number | string | null = 12) => ({ module: 'hk', entity, id, action: 'updated', version: 5 });

  it('a visit moves My rooms, the admin boards and the Admin Home housekeeping card', () => {
    const wanted = [['hk', 'rooms'], ['hk', 'admin'], ['home', 'summary']];
    expect(manifest.onNotice?.(notice('visit'))).toEqual(wanted);
    expect(registry.noticeKeys(notice('visit'))).toEqual(wanted);
    // A list-wide notice (the morning visits were closed) names no id and moves the same things.
    expect(hkNoticeKeys(notice('visit', null))).toEqual(wanted);
  });

  it('a note moves the notes, a minibar entry the Minibar', () => {
    expect(hkNoticeKeys(notice('note', '101'))).toEqual([['hk', 'notes']]);
    expect(hkNoticeKeys(notice('minibar', 'card-1'))).toEqual([['hk', 'minibar']]);
  });

  it('anything else makes the whole module stale', () => {
    expect(hkNoticeKeys(notice('settings', null))).toEqual([['hk']]);
  });
});

describe('the query keys', () => {
  it('all start with hk, and the roots match what the screens fetch', () => {
    expect(roomsKey(null)).toEqual(['hk', 'rooms', null]);
    expect(roomsKey('morning')).toEqual(['hk', 'rooms', 'morning']);
    expect(notesKey('101')).toEqual(['hk', 'notes', '101']);
    expect(ROOMS_ROOT).toEqual(['hk', 'rooms']);
    expect(NOTES_ROOT).toEqual(['hk', 'notes']);
    expect(MINIBAR_ROOT).toEqual(['hk', 'minibar']);
    expect(ADMIN_ROOT).toEqual(['hk', 'admin']);
    expect(hkKeys.all()).toEqual(['hk']);
  });
});
