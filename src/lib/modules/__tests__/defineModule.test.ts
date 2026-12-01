import { defineModule } from '../defineModule';
import { fakeComponent, fakeManifest } from '../testing';
import type { ModuleManifest } from '../types';

describe('defineModule', () => {
  it('returns the manifest it is given, unchanged', () => {
    const manifest: ModuleManifest = fakeManifest('exit_pass', {
      tab: undefined,
      keywords: ['leave'],
      links: [{ web: '/exitpass/:id', app: (params) => `/m/exit_pass/${params.id}` }],
    });
    expect(defineModule(manifest)).toBe(manifest);
  });

  it('lets a module write its manifest as a literal and have every field checked by the compiler', () => {
    const manifest = defineModule({
      id: 'notification',
      title: 'Notifications',
      icon: 'bell',
      group: 'everyday',
      order: 90,
      entry: '/(tabs)/inbox',
      menuCap: 'notification.menu',
      tab: { slot: 'inbox', component: fakeComponent('Inbox') },
      inbox: {
        title: 'Notifications',
        cap: 'notification.access',
        count: (c) => c.counts['notification.unread'] ?? 0,
        component: fakeComponent('Section'),
      },
      onNotice: (n) => [['notification', 'list'], ['notification', 'counts', n.version]],
      outbox: { read: { onRejected: () => undefined } },
    });
    expect(manifest.inbox?.count({ counts: { 'notification.unread': 4 }, badge: 4, rows: [] })).toBe(4);
    expect(manifest.onNotice?.({ module: 'notification', entity: 'item', id: 1, action: 'created', version: 7 })).toEqual([
      ['notification', 'list'],
      ['notification', 'counts', 7],
    ]);
  });
});
