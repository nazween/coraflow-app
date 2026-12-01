import { createRegistry } from '@/lib/modules';

import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });

const COUNTS = (counts: Record<string, number>) => ({ counts, badge: 0, rows: [] });

describe('the task manifest', () => {
  it('has the identity the plan gives it, and passes the registry in strict mode', () => {
    expect(manifest).toMatchObject({
      id: 'task',
      title: 'Tasks',
      icon: 'tasks',
      group: 'operations',
      order: 60,
      entry: '/m/task',
      menuCap: 'task.menu',
      keywords: ['todo', 'jobs', 'assign'],
    });
    expect(registry.issues).toEqual([]);
  });

  it('declares no quick action: the Home tiles are named by the server and open /m/task', () => {
    expect(manifest.quickAction).toBeUndefined();
  });

  it('is a launcher tile for a person who holds task.menu, and only for them', () => {
    expect(registry.visibleModules(['task.access', 'task.menu']).map((module) => module.id)).toEqual(['task']);
    expect(registry.visibleModules(['task.access'])).toEqual([]);
  });

  it("maps the website's pages to the screens, and a task link to that task", () => {
    expect(registry.resolveWebUrl('/tasks')).toBe('/m/task');
    expect(registry.resolveWebUrl('/tasks/12')).toBe('/m/task/12');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/tasks/12')).toBe('/m/task/12');
    // A web id that is not a number never becomes a route.
    expect(registry.resolveWebUrl('/tasks/abc')).toBe('/m/task');
  });

  it('has a handler for each of the six writes', () => {
    const kinds = ['create', 'update', 'status', 'delete', 'comment_add', 'comment_remove'];
    expect(Object.keys(manifest.outbox ?? {}).sort()).toEqual([...kinds].sort());
    for (const kind of kinds) expect(registry.outboxHandler('task', kind)).toBeDefined();
  });

  it('answers a notice with the lists, the counts, the task, the Inbox counts and the Home summary', () => {
    const notice = { module: 'task', entity: 'task', id: 12, action: 'created', version: 5 };
    const wanted = [['task', 'list'], ['task', 'counts'], ['task', 'detail', 12], ['task', 'comments', 12], ['notification', 'counts'], ['home', 'summary']];
    expect(manifest.onNotice?.(notice)).toEqual(wanted);
    expect(registry.noticeKeys(notice)).toEqual(wanted);
  });
});

describe('the Inbox section', () => {
  it('is the Tasks section for task.access, counted by the key task.open of the Inbox counts', () => {
    expect(manifest.inbox).toMatchObject({ title: 'Tasks', cap: 'task.access' });
    const sections = registry.inboxSections(['task.access']);
    expect(sections.map((section) => [section.module, section.title])).toEqual([['task', 'Tasks']]);
    expect(sections[0].count(COUNTS({ 'task.open': 4 }))).toBe(4);
    // A key the server did not send is nothing, and a count never goes below nothing.
    expect(sections[0].count(COUNTS({}))).toBe(0);
    expect(sections[0].count(COUNTS({ 'task.open': -2 }))).toBe(0);
  });

  it('is hidden from a person without task.access', () => {
    expect(registry.inboxSections([])).toEqual([]);
  });
});
