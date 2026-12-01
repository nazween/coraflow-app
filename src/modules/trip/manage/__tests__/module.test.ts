/**
 * What part 2 adds to the manifest: its nine outbox kinds, its four web links, and the registration of its two slots.
 */
import { renderHook } from '@testing-library/react-native';

import { createRegistry } from '@/lib/modules';

import { resetSlots, useDetailActions, useHubHeaderAction } from '../../slots';
import manifest from '../../module';
import { joinHandler, leaveHandler } from '../../outbox';
import {
  CREATE_KIND,
  DELETE_KIND,
  DEPARTED_KIND,
  PARTICIPANT_ADD_KIND,
  PARTICIPANT_REMOVE_KIND,
  RETURNED_KIND,
  ROLL_CALL_KIND,
  THIRD_PARTY_ADD_KIND,
  UPDATE_KIND,
  createEntry,
  deleteEntry,
  departedEntry,
  guestAddEntry,
  guestRemoveEntry,
  participantAddEntry,
  returnedEntry,
  rollCallEntry,
  staffRemoveEntry,
  tripIdOfPath,
  updateEntry,
} from '../api';
import { DetailActions } from '../components/DetailActions';
import { HubHeaderButtons } from '../components/HeaderButtons';
import { rollCallKey } from '../keys';
import { registerManage } from '../register';
import { createHandler, manageOutbox } from '../outbox';

const registry = createRegistry([manifest], { strict: true });

describe('the manifest with part 2', () => {
  it('still has the identity part 1 gave it and passes the registry in strict mode', () => {
    expect(manifest).toMatchObject({ id: 'trip', title: 'Trips', icon: 'map', group: 'everyday', order: 50, entry: '/m/trip', menuCap: 'trip.menu' });
    expect(registry.issues).toEqual([]);
    expect(manifest.quickAction).toBeUndefined();
  });

  it('has a handler for every write: join and leave of part 1, and the nine of part 2', () => {
    expect(Object.keys(manifest.outbox ?? {}).sort()).toEqual(
      ['join', 'leave', 'create', 'update', 'delete', 'participant_add', 'participant_remove', 'third_party_add', 'roll_call', 'departed', 'returned'].sort(),
    );
    expect(registry.outboxHandler('trip', 'join')).toBe(joinHandler);
    expect(registry.outboxHandler('trip', 'leave')).toBe(leaveHandler);
    expect(registry.outboxHandler('trip', CREATE_KIND)).toBe(createHandler);
    for (const kind of [UPDATE_KIND, DELETE_KIND, PARTICIPANT_ADD_KIND, PARTICIPANT_REMOVE_KIND, THIRD_PARTY_ADD_KIND, ROLL_CALL_KIND, DEPARTED_KIND, RETURNED_KIND]) {
      expect(registry.outboxHandler('trip', kind)).toBe(manageOutbox[kind]);
      expect(manageOutbox[kind].onRejected).toBeDefined();
    }
  });

  it('opens the manager\'s pages from the website\'s links, and still the upcoming trips from the old ones', () => {
    expect(registry.resolveWebUrl('/portal/trips')).toBe('/m/trip/manage');
    expect(registry.resolveWebUrl('/portal/trips/history')).toBe('/m/trip/manage?tab=history');
    expect(registry.resolveWebUrl('/portal/trips/security/view')).toBe('/m/trip/security');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/portal/trips/history')).toBe('/m/trip/manage?tab=history');
    expect(registry.resolveWebUrl('/portal/trips/upcoming')).toBe('/m/trip');
    expect(registry.resolveWebUrl('/trips')).toBe('/m/trip');
  });

  it('makes a roll call stale with the trip it belongs to: its key is under the trip\'s own', () => {
    expect(rollCallKey(7)).toEqual(['trip', 'detail', 7, 'roll-call']);
    expect(rollCallKey('7')).toEqual(rollCallKey(7));
    expect(registry.noticeKeys({ module: 'trip', entity: 'trip', id: 7, action: 'roll_call', version: 3 })).toContainEqual(['trip', 'detail', 7]);
  });
});

describe('the outbox entries of part 2', () => {
  it('is the website\'s routes, with the method that tells them apart', () => {
    const body = { name: 'Sandbank picnic', departure_at: 'a', return_at: 'b', location: 'c', max_participants: 5, visibility: 'Public' as const };
    expect(createEntry(body)).toEqual({ module: 'trip', kind: 'create', method: 'POST', path: '/trips', body });
    expect(updateEntry(3, { name: 'x' })).toEqual({ module: 'trip', kind: 'update', method: 'PATCH', path: '/trips/3', body: { name: 'x' } });
    expect(deleteEntry('3')).toEqual({ module: 'trip', kind: 'delete', method: 'DELETE', path: '/trips/3' });
    expect(participantAddEntry(3, 'TEST0901')).toEqual({ module: 'trip', kind: 'participant_add', method: 'POST', path: '/trips/3/participants', body: { staff_id: 'TEST0901' } });
    expect(staffRemoveEntry(3, 'TEST0901')).toEqual({ module: 'trip', kind: 'participant_remove', method: 'DELETE', path: '/trips/3/participants/staff/TEST0901' });
    expect(guestRemoveEntry(3, 8)).toEqual({ module: 'trip', kind: 'participant_remove', method: 'DELETE', path: '/trips/3/participants/third-party/8' });
    expect(guestAddEntry(3, { name: ' Sample Guest ', organization: ' ' })).toMatchObject({ kind: 'third_party_add', path: '/trips/3/participants/third-party', body: { name: 'Sample Guest' } });
    expect(guestAddEntry(3, { name: 'Sample Guest', organization: 'Sample Resort' }).body).toEqual({ name: 'Sample Guest', organization: 'Sample Resort' });
    expect(rollCallEntry(3, { mode: 'depart', staff: [], third_party: [] })).toMatchObject({ kind: 'roll_call', method: 'POST', path: '/trips/3/roll-call' });
    expect(departedEntry(3)).toEqual({ module: 'trip', kind: 'departed', method: 'POST', path: '/trips/3/departed' });
    expect(returnedEntry(3)).toEqual({ module: 'trip', kind: 'returned', method: 'POST', path: '/trips/3/returned' });
  });

  it('sends the people file of a new trip as the entry\'s files, in the field the server reads', () => {
    const body = { name: 'Sandbank picnic', departure_at: 'a', return_at: 'b', location: 'c', max_participants: 5, visibility: 'Public' as const };
    const entry = createEntry(body, { uri: 'file:///cache/DocumentPicker/people.csv', name: 'people.csv', type: 'text/csv', size: 40 });
    expect(entry.files).toEqual([{ field: 'participants_csv', uri: 'file:///cache/DocumentPicker/people.csv', name: 'people.csv', type: 'text/csv' }]);
    expect(entry.body).toBe(body);
  });

  it('never puts anything but a trip id into a path', () => {
    expect(() => updateEntry('1/../me', {})).toThrow();
    expect(() => deleteEntry('abc')).toThrow();
    expect(tripIdOfPath('/trips/12/participants')).toBe(12);
    expect(tripIdOfPath('/trips/12')).toBe(12);
    expect(tripIdOfPath('/trips')).toBeNull();
    expect(tripIdOfPath('/exit-passes/12')).toBeNull();
  });
});

describe('the slots', () => {
  afterEach(() => registerManage());

  it('hold the two components of part 2 as soon as the module is loaded (the manifest imports ./manage/register)', async () => {
    const { result } = await renderHook(() => ({ header: useHubHeaderAction(), actions: useDetailActions() }));
    expect(result.current.header).toBe(HubHeaderButtons);
    expect(result.current.actions).toBe(DetailActions);
  });

  it('can be registered again after a reset, and registering twice is harmless', async () => {
    resetSlots();
    registerManage();
    registerManage();
    const { result } = await renderHook(() => useHubHeaderAction());
    expect(result.current).toBe(HubHeaderButtons);
  });
});
