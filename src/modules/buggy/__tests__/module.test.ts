import { createRegistry, type InboxCounts } from '@/lib/modules';

import { BUGGY_LIST_ROOT, buggyKeys, buggyNoticeKeys, inboxRequestsKey, openRequestKey, requestDetailKey, requestListKey } from '../keys';
import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });

const inbox = (counts: Record<string, number>): InboxCounts => ({ counts, badge: 0, rows: [] });

describe('the buggy manifest', () => {
  it('has the identity the plan gives it, and passes the registry in strict mode', () => {
    expect(manifest).toMatchObject({
      id: 'buggy',
      title: 'Buggy',
      icon: 'buggy',
      group: 'everyday',
      order: 40,
      entry: '/m/buggy',
      menuCap: 'buggy.menu',
      keywords: ['cart', 'repair', 'maintenance'],
    });
    expect(registry.issues).toEqual([]);
  });

  it("declares no quick action: Home's Buggy tile is named by the server and opens the list", () => {
    expect(manifest.quickAction).toBeUndefined();
  });

  it('is a launcher tile for a person who holds buggy.menu, and only for them', () => {
    expect(registry.visibleModules(['buggy.access', 'buggy.menu']).map((module) => module.id)).toEqual(['buggy']);
    expect(registry.visibleModules(['buggy.access'])).toEqual([]);
  });

  it("maps the website's pages to the screens", () => {
    expect(registry.resolveWebUrl('/buggy')).toBe('/m/buggy');
    expect(registry.resolveWebUrl('/buggy/create')).toBe('/m/buggy/new');
    expect(registry.resolveWebUrl('/buggy/42')).toBe('/m/buggy/42');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/buggy')).toBe('/m/buggy');
  });

  it('has a handler for each of the three writes', () => {
    expect(Object.keys(manifest.outbox ?? {}).sort()).toEqual(['cancel', 'create', 'update']);
    for (const kind of ['create', 'cancel', 'update']) {
      expect(registry.outboxHandler('buggy', kind)?.onRejected).toBeDefined();
      expect(registry.outboxHandler('buggy', kind)?.onDone).toBeDefined();
    }
  });

  it('is saved to disk like any module: the list shows with no connection', () => {
    expect(registry.noPersistModules()).toEqual([]);
  });
});

describe('the Inbox section', () => {
  it('is for managers: it needs buggy.manage, and is called "Buggy requests"', () => {
    expect(manifest.inbox).toMatchObject({ title: 'Buggy requests', cap: 'buggy.manage' });
    expect(registry.inboxSections(['buggy.access', 'buggy.manage']).map((section) => section.title)).toEqual(['Buggy requests']);
    expect(registry.inboxSections(['buggy.access', 'buggy.request'])).toEqual([]);
    expect(registry.inboxSections([])).toEqual([]);
  });

  it('counts the key buggy.pending of the Inbox counts, and 0 when it is missing', () => {
    const [section] = registry.inboxSections(['buggy.manage']);
    expect(section.count(inbox({ 'buggy.pending': 4, 'exit_pass.pending': 9 }))).toBe(4);
    expect(section.count(inbox({ 'exit_pass.pending': 9 }))).toBe(0);
  });

  it('draws only its rows: it is a component the host renders with no props', () => {
    expect(typeof manifest.inbox?.component).toBe('function');
  });
});

describe('a change notice', () => {
  it('makes the whole module stale and moves the Inbox counts, but not the Home summary', () => {
    const notice = { module: 'buggy', entity: 'request', id: 12, action: 'updated', version: 5 };
    const wanted = [['buggy'], ['notification', 'counts']];
    expect(manifest.onNotice?.(notice)).toEqual(wanted);
    expect(registry.noticeKeys(notice)).toEqual(wanted);
    expect(buggyNoticeKeys()).toEqual(wanted);
    expect(registry.noticeKeys(notice)).not.toContainEqual(['home', 'summary']);
  });

  it('keeps every key a screen reads under the module id, so the root reaches each of them', () => {
    expect(requestListKey('pending')).toEqual(['buggy', 'list', { status: 'pending' }]);
    expect(requestDetailKey('12')).toEqual(buggyKeys.detail(12));
    expect(BUGGY_LIST_ROOT).toEqual(['buggy', 'list']);
    for (const key of [requestListKey('all'), requestDetailKey(12), openRequestKey(), inboxRequestsKey()]) {
      expect(key[0]).toBe('buggy');
    }
  });
});
