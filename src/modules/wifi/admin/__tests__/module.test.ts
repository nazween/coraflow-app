import { createRegistry } from '@/lib/modules';

import manifest from '../../module';
import { REQUEST_APPROVE_KIND, REQUEST_REJECT_KIND } from '../constants';
import { wifiAdminOutbox } from '../outbox';

const registry = createRegistry([manifest], { strict: true });

describe('the approver parts of the WiFi manifest', () => {
  it('declares the two outbox kinds, and the registry hands the same handlers back', () => {
    expect(Object.keys(manifest.outbox ?? {}).sort()).toEqual([REQUEST_APPROVE_KIND, REQUEST_REJECT_KIND].sort());
    expect(REQUEST_APPROVE_KIND).toBe('request_approve');
    expect(REQUEST_REJECT_KIND).toBe('request_reject');
    expect(registry.outboxHandler('wifi', 'request_approve')).toBe(wifiAdminOutbox.request_approve);
    expect(registry.outboxHandler('wifi', 'request_reject')).toBe(wifiAdminOutbox.request_reject);
    expect(registry.outboxHandler('wifi', 'something_else')).toBeUndefined();
  });

  it('has a handler for what happens on done and on refused, for each', () => {
    for (const handler of Object.values(wifiAdminOutbox)) {
      expect(typeof handler.onDone).toBe('function');
      expect(typeof handler.onRejected).toBe('function');
    }
  });

  it('stays valid in strict mode and keeps everything off the disk', () => {
    expect(registry.issues).toEqual([]);
    expect(registry.noPersistModules()).toEqual(['wifi']);
  });

  it('answers a WiFi notice with the approver list too (the key the list is stored under starts with it)', () => {
    const keys = manifest.onNotice?.({ module: 'wifi', entity: 'device_request', id: 3, action: 'created', version: 9 }) ?? [];
    expect(keys).toContainEqual(['wifi', 'requests']);
  });
});
