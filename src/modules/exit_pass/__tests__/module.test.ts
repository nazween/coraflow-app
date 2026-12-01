import { createRegistry } from '@/lib/modules';

import { EXIT_PASS_LIST_ROOT, exitPassKeys, exitPassNoticeKeys } from '../keys';
import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });

describe('the exit pass manifest', () => {
  it('has the identity the plan gives it, and passes the registry in strict mode', () => {
    expect(manifest).toMatchObject({
      id: 'exit_pass',
      title: 'Exit pass',
      icon: 'exit',
      group: 'everyday',
      order: 20,
      entry: '/m/exit_pass',
      menuCap: 'exit_pass.menu',
      keywords: ['leave', 'island', 'out', 'pass'],
    });
    expect(registry.issues).toEqual([]);
  });

  it('declares no quick action: the Home tiles are named by the server and open the routes', () => {
    expect(manifest.quickAction).toBeUndefined();
  });

  it('is a launcher tile for a person who holds exit_pass.menu, and only for them', () => {
    expect(registry.visibleModules(['exit_pass.access', 'exit_pass.menu']).map((module) => module.id)).toEqual(['exit_pass']);
    expect(registry.visibleModules(['exit_pass.access'])).toEqual([]);
  });

  it("maps the website's pages to the screens", () => {
    expect(registry.resolveWebUrl('/portal/exitpass')).toBe('/m/exit_pass/new');
    expect(registry.resolveWebUrl('/portal/exitpass/history')).toBe('/m/exit_pass');
    expect(registry.resolveWebUrl('/exitpass')).toBe('/m/exit_pass');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/portal/exitpass')).toBe('/m/exit_pass/new');
  });

  it('has a handler for each of the four writes of part 1 (part 2 adds its own four, see flow/__tests__/module.test.ts)', () => {
    expect(Object.keys(manifest.outbox ?? {})).toEqual(expect.arrayContaining(['create', 'delete', 'on_behalf', 'update']));
    for (const kind of ['create', 'update', 'delete', 'on_behalf']) {
      expect(registry.outboxHandler('exit_pass', kind)).toBeDefined();
    }
  });

  it('answers a notice with the whole module, the Inbox counts and the Home summary', () => {
    const notice = { module: 'exit_pass', entity: 'pass', id: 12, action: 'approved', version: 5 };
    const wanted = [['exit_pass'], ['notification', 'counts'], ['home', 'summary']];
    expect(manifest.onNotice?.(notice)).toEqual(wanted);
    expect(registry.noticeKeys(notice)).toEqual(wanted);
    // A list-wide notice (a pass expired) names no id and still reaches every list and detail.
    expect(exitPassNoticeKeys({ ...notice, id: null, action: 'expired' })).toEqual(wanted);
  });

  it('keeps every key under the module id, so the default invalidation matches what the screens fetch', () => {
    expect(EXIT_PASS_LIST_ROOT).toEqual(['exit_pass', 'list']);
    expect(exitPassKeys.detail('12')).toEqual(['exit_pass', 'detail', 12]);
    expect(exitPassKeys.list({ scope: 'mine' })).toEqual(['exit_pass', 'list', { scope: 'mine' }]);
  });

  it('is saved to disk like any module: an approved pass has to show offline', () => {
    expect(registry.noPersistModules()).toEqual([]);
  });
});
