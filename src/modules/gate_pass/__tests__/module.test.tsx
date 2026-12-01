import fs from 'node:fs';
import path from 'node:path';

import { getRoutes } from 'expo-router/build/getRoutes';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { act, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { createRegistry } from '@/lib/modules';
import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp } from '@/testing';

import manifest from '../module';
import { APPROVER_CAPS, installGatePassRoutes, pass, pending } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

describe('the manifest', () => {
  const registry = createRegistry([manifest]);

  it('is valid and says what the plan says', () => {
    expect(registry.issues).toEqual([]);
    expect(manifest).toMatchObject({
      id: 'gate_pass',
      title: 'Gate pass',
      icon: 'gate',
      group: 'everyday',
      order: 30,
      entry: '/m/gate_pass',
      menuCap: 'gate_pass.menu',
      keywords: ['jetty', 'supplier', 'items'],
    });
    expect(registry.get('gate_pass')).toBeDefined();
  });

  it('declares no quick action, and keeps persistence on (the QR links opt out on their own query)', () => {
    expect(manifest.quickAction).toBeUndefined();
    expect(manifest.persist).toBeUndefined();
    expect(registry.noPersistModules()).toEqual([]);
  });

  it('shows in the launcher only to a person who holds gate_pass.menu', () => {
    expect(registry.visibleModules(['gate_pass.menu']).map((m) => m.id)).toEqual(['gate_pass']);
    expect(registry.visibleModules(['gate_pass.access', 'gate_pass.create'])).toEqual([]);
  });

  it('has an Inbox section for gate_pass.approve that counts gate_pass.pending', () => {
    expect(manifest.inbox).toMatchObject({ title: 'Gate passes', cap: 'gate_pass.approve' });
    const count = manifest.inbox?.count;
    expect(count?.({ counts: { 'gate_pass.pending': 4 }, badge: 9, rows: [] })).toBe(4);
    expect(count?.({ counts: {}, badge: 9, rows: [] })).toBe(0);
    expect(registry.inboxSections(['gate_pass.approve']).map((section) => section.title)).toEqual(['Gate passes']);
    expect(registry.inboxSections(['gate_pass.access', 'gate_pass.approvals'])).toEqual([]);
  });

  it('registers create, approve and reject in the outbox', () => {
    for (const kind of ['create', 'approve', 'reject']) {
      const handler = registry.outboxHandler('gate_pass', kind);
      expect(handler?.onDone).toBeInstanceOf(Function);
      expect(handler?.onRejected).toBeInstanceOf(Function);
    }
    expect(registry.outboxHandler('gate_pass', 'other')).toBeUndefined();
  });
});

describe('change notices', () => {
  const registry = createRegistry([manifest]);

  it('make the lists, the pass, its codes, the counts, the Inbox counts and Home stale', () => {
    expect(registry.noticeKeys({ module: 'gate_pass', entity: 'pass', id: 12, action: 'approved', version: 7 })).toEqual([
      ['gate_pass', 'list'],
      ['gate_pass', 'detail', 12],
      ['gate_pass', 'qr-links', 12],
      ['gate_pass', 'counts'],
      ['notification', 'counts'],
      ['home', 'summary'],
    ]);
  });

  it('make every pass stale for a notice with no id', () => {
    expect(registry.noticeKeys({ module: 'gate_pass', entity: 'pass', id: null, action: 'created', version: 8 })).toEqual([
      ['gate_pass', 'list'],
      ['gate_pass', 'detail'],
      ['gate_pass', 'qr-links'],
      ['gate_pass', 'counts'],
      ['notification', 'counts'],
      ['home', 'summary'],
    ]);
  });
});

describe('web links', () => {
  const registry = createRegistry([manifest]);

  it("open the module from the website's gate pass pages", () => {
    expect(registry.resolveWebUrl('/gatepass')).toBe('/m/gate_pass');
    expect(registry.resolveWebUrl('/gate-passes')).toBe('/m/gate_pass');
    expect(registry.resolveWebUrl('/gatepass/show/12')).toBe('/m/gate_pass/12');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/gatepass/show/12')).toBe('/m/gate_pass/12');
  });

  it('open the To approve tab for the pending page', () => {
    expect(registry.resolveWebUrl('/gatepass/pending')).toBe('/m/gate_pass?tab=approvals');
  });

  it('turn an id that is not digits into the list, never into a route', () => {
    expect(registry.resolveWebUrl('/gatepass/show/abc')).toBe('/m/gate_pass');
    expect(registry.resolveWebUrl('/gatepass/show/1%2F..%2Fx')).toBeNull();
  });
});

describe('the route files', () => {
  const routes = path.join(__dirname, '..', '..', '..', 'app', 'm', 'gate_pass');

  it('are thin: they only render a screen of the module', () => {
    for (const file of ['index.tsx', 'new.tsx', path.join('[id]', 'index.tsx'), path.join('[id]', 'qr.tsx')]) {
      const source = fs.readFileSync(path.join(routes, file), 'utf8');
      expect(source.split('\n').length).toBeLessThan(15);
      expect(source).toContain('@/modules/gate_pass/screens/');
    }
  });

  interface RouteNode {
    route: string;
    children: RouteNode[];
    type: string;
  }
  function names(node: RouteNode, prefix = ''): string[] {
    const here = node.route === '' ? prefix : prefix === '' ? node.route : `${prefix}/${node.route}`;
    const own = node.type === 'route' || node.type === 'layout' ? [node.type === 'layout' ? `${here}/_layout` : here] : [];
    return [...own, ...node.children.flatMap((child) => names(child, here))];
  }

  it('make the four routes of the plan and the stack layout', () => {
    const root = getRoutes(getMockContext('./src/app'), { ignoreEntryPoints: true, ignoreRequireErrors: false, platform: 'ios' }) as unknown as RouteNode;
    const all = names(root);
    for (const route of ['m/gate_pass/_layout', 'm/gate_pass/index', 'm/gate_pass/new', 'm/gate_pass/[id]/index', 'm/gate_pass/[id]/qr']) {
      expect(all).toContain(route);
    }
  });
});

describe('through the real app', () => {
  async function launch(caps: string[]) {
    const server = createFakeServer();
    installGatePassRoutes(server, [pending(1), pass(2, { stage: 'receiver_pending' })], {
      qr: { 12: { receiver: { url: 'https://portal.example.test/gatepass/public/receiver/abc', used: false }, items_received: null } },
    });
    const app = await renderApp({ session: 'hod', caps, server, manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    return { app, server };
  }

  async function visit(route: string, testID: string) {
    await act(async () => {
      router.push(route as never);
    });
    expect(await screen.findByTestId(testID)).toBeTruthy();
  }

  it('opens every screen of the module from its route file', async () => {
    await launch(APPROVER_CAPS);
    await visit('/m/gate_pass', 'gate-pass-list-screen');
    expect(await screen.findByText('GP-0001 · Test Supplier 01')).toBeTruthy();
    await visit('/m/gate_pass/11', 'gate-pass-detail-screen');
    expect(await screen.findByTestId('gate-pass-number')).toHaveTextContent('GP-0001');
    await visit('/m/gate_pass/12/qr', 'gate-pass-qr-screen');
    expect(await screen.findByTestId('gate-pass-qr-receiver')).toBeTruthy();
    await visit('/m/gate_pass/new', 'gate-pass-new-screen');
    expect(await screen.findByRole('button', { name: 'Next: items' })).toBeTruthy();
  });

  it('opens the To approve tab for ?tab=approvals', async () => {
    await launch(APPROVER_CAPS);
    await visit('/m/gate_pass?tab=approvals', 'gate-pass-list-screen');
    expect(await screen.findByRole('radio', { name: /To approve/ })).toHaveProp('accessibilityState', expect.objectContaining({ checked: true }));
  });
});
