/**
 * What part 2 adds to the exit pass manifest: the Inbox section, the four outbox kinds, the three links, the notice keys that reach
 * the approvals and the gate, and the two slots filled when the module is loaded.
 */
import { renderHook } from '@testing-library/react-native';

import { createRegistry } from '@/lib/modules';

import { exitPassKeys } from '../../keys';
import manifest from '../../module';
import { useDetailFooter, useHubRows } from '../../slots';
import { DetailFooter } from '../components/DetailFooter';
import { HubRows } from '../components/HubRows';
import { InboxSection } from '../components/InboxSection';
import { approvalsKey, countsKey, departuresKey, gateKey } from '../keys';

const registry = createRegistry([manifest], { strict: true });

describe('the exit pass manifest with part 2', () => {
  it('still passes the registry in strict mode', () => {
    expect(registry.issues).toEqual([]);
  });

  it('declares the Exit passes section of the Inbox for exit_pass.approve, counted from the key exit_pass.pending', () => {
    expect(manifest.inbox).toMatchObject({ title: 'Exit passes', cap: 'exit_pass.approve', component: InboxSection });
    const count = manifest.inbox?.count;
    expect(count?.({ counts: { 'exit_pass.pending': 4 }, badge: 9, rows: [] })).toBe(4);
    expect(count?.({ counts: {}, badge: 9, rows: [] })).toBe(0);
    expect(count?.({ counts: { 'gate_pass.pending': 3 }, badge: 3, rows: [] })).toBe(0);
  });

  it('shows the Inbox section only to a person who holds exit_pass.approve', () => {
    expect(registry.inboxSections(['exit_pass.approve']).map((section) => section.title)).toEqual(['Exit passes']);
    expect(registry.inboxSections(['exit_pass.access', 'exit_pass.security'])).toEqual([]);
  });

  it('has a handler for each of the four writes of part 2, next to part 1\'s four', () => {
    expect(Object.keys(manifest.outbox ?? {}).sort()).toEqual(['approve', 'create', 'delete', 'on_behalf', 'reject', 'security_approve', 'security_reject', 'update']);
    for (const kind of ['approve', 'reject', 'security_approve', 'security_reject']) {
      expect(registry.outboxHandler('exit_pass', kind)?.onDone).toBeInstanceOf(Function);
      expect(registry.outboxHandler('exit_pass', kind)?.onRejected).toBeInstanceOf(Function);
    }
  });

  it("maps the website's approval and gate pages to the screens, and keeps part 1's links", () => {
    expect(registry.resolveWebUrl('/portal/exitpass/pending')).toBe('/m/exit_pass/pending');
    expect(registry.resolveWebUrl('/portal/exitpass/securityCheck')).toBe('/m/exit_pass/security-check');
    expect(registry.resolveWebUrl('/portal/exitpass/todaysDeparture')).toBe('/m/exit_pass/departures');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/portal/exitpass/pending')).toBe('/m/exit_pass/pending');
    expect(registry.resolveWebUrl('/portal/exitpass')).toBe('/m/exit_pass/new');
    expect(registry.resolveWebUrl('/portal/exitpass/history')).toBe('/m/exit_pass');
  });

  it('still declares no quick action: Home\'s tiles are named by the server', () => {
    expect(manifest.quickAction).toBeUndefined();
  });

  it('answers a notice with a key that reaches the list, the detail, the counts, the approvals, the gate and Today, and the Inbox counts and Home', () => {
    const notice = { module: 'exit_pass', entity: 'pass', id: 12, action: 'cleared', version: 5 };
    const wanted = registry.noticeKeys(notice);
    expect(wanted).toEqual(expect.arrayContaining([['notification', 'counts'], ['home', 'summary']]));

    // TanStack matches by key prefix: every key of the module must start with one of the keys the notice names.
    const reached = (key: readonly unknown[]) => wanted.some((candidate) => candidate.every((part, index) => JSON.stringify(part) === JSON.stringify(key[index])));
    for (const key of [
      exitPassKeys.list({ scope: 'mine' }),
      exitPassKeys.detail(12),
      countsKey(),
      approvalsKey({ status: 'pending' }),
      approvalsKey({ status: 'approved', department: ['Test Kitchen'] }),
      gateKey(),
      departuresKey(),
    ]) {
      expect(reached(key)).toBe(true);
    }
    // A list-wide notice (a pass expired) names no id and reaches them too.
    expect(registry.noticeKeys({ ...notice, id: null, action: 'expired' })).toEqual(wanted);
  });
});

describe('the slots of part 1', () => {
  it('are filled when the module is loaded: the hub rows and the detail footer', async () => {
    const rows = await renderHook(() => useHubRows());
    const footer = await renderHook(() => useDetailFooter());
    expect(rows.result.current).toBe(HubRows);
    expect(footer.result.current).toBe(DetailFooter);
  });
});
