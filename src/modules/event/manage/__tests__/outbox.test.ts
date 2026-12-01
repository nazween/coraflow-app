/**
 * The outbox side of part 2 (EVT-10 to EVT-13): the four handlers the manifest declares, the optimistic change each request makes,
 * what an answer and a refusal do to the cache, the sentence a toast says, and a phone that cannot save a write.
 */
import type { QueryClient } from '@tanstack/react-query';

import type { OutboxEntry } from '@/lib/outbox';
import { createTestQueryClient } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { enqueue } from '../../api';
import { eventDetailKey, eventListKey } from '../../keys';
import { parseEvent, parseEventDetail } from '../../schemas';
import type { EventItem } from '../../types';
import { EMPLOYEE, individual } from '../../testing/portal';
import {
  bindManageClient,
  manageEventIdOf,
  manageOutbox,
  requestCapacity,
  requestCreate,
  requestDelete,
  requestUpdate,
  resetManageState,
  sentenceOf,
} from '../outbox';
import type { CreateEventBody } from '../types';

jest.mock('../../api', () => ({
  ...jest.requireActual('../../api'),
  enqueue: jest.fn(async () => 'entry-1'),
}));
const enqueueMock = enqueue as jest.Mock;

const ME = { id: EMPLOYEE.id, staff_id: EMPLOYEE.staff_id, name: EMPLOYEE.name };
const toastMessage = () => toastStore.get().current?.message;

const MANAGER = { join: false, leave: false, manage: true, broadcast: true, delete: true };
const wire = (id: number, overrides = {}) => individual({ id, name: `Event ${id}`, max_participants: 10, can: MANAGER, ...overrides }, [2, 3]).event;
const rowOf = (id: number, overrides = {}) => parseEvent(wire(id, overrides))!;

function entry(kind: string, path: string, body: unknown = null): OutboxEntry {
  return { id: 'entry-1', userId: 'u1', module: 'event', kind, method: 'POST', path, body, files: [], dependsOn: null, notBefore: null, createdAt: 0, attempts: 1, nextAt: null, state: 'sending', lastError: null };
}

function cached(): QueryClient {
  const client = createTestQueryClient();
  client.setQueryData(eventListKey('manage'), { pages: [{ data: [rowOf(3), rowOf(1)], meta: {} }], pageParams: [undefined] });
  client.setQueryData(eventDetailKey(1), { data: parseEventDetail(wire(1))!, meta: {} });
  return client;
}
const ids = (client: QueryClient) => (client.getQueryData(eventListKey('manage')) as { pages: { data: EventItem[] }[] }).pages[0].data.map((row) => row.id);
const rowFor = (client: QueryClient, id: number) => (client.getQueryData(eventListKey('manage')) as { pages: { data: EventItem[] }[] }).pages[0].data.find((row) => row.id === id)!;

const BODY: CreateEventBody = { name: 'Quiz night', starts_at: '2099-04-01T19:00:00+05:00', max_participants: 30, visibility: 'Private', mode: 'individual', notify: false };

beforeEach(() => {
  resetToasts();
  resetManageState();
  enqueueMock.mockReset();
  enqueueMock.mockImplementation(async () => 'entry-1');
});

describe('the entry of a write', () => {
  it.each([
    ['/events/12', 12],
    ['/events/7/capacity', 7],
  ])('knows the event of %s', (path, id) => {
    expect(manageEventIdOf({ path })).toBe(id);
  });

  it.each([['/events'], ['/events/abc'], ['/events/12/join'], ['/events/12/broadcast'], ['/trips/12'], ['']])('knows no event in %p', (path) => {
    expect(manageEventIdOf({ path })).toBeNull();
  });
});

describe('the sentence of a refusal', () => {
  it('is the first message of a 422\'s fields: it names what is wrong', () => {
    expect(sentenceOf({ message: 'Please check the form.', fields: { max_participants: ['New capacity (4) cannot be less than current participants (6).'] } })).toBe(
      'New capacity (4) cannot be less than current participants (6).',
    );
  });

  it('is the server\'s message when there are no fields, and a fallback when there is neither', () => {
    expect(sentenceOf({ message: ' You can only change your own events. ' })).toBe('You can only change your own events.');
    expect(sentenceOf({})).toBe("That didn't go through. Try again.");
    expect(sentenceOf({ message: '  ', fields: { name: [] } })).toBe("That didn't go through. Try again.");
  });
});

describe('the manifest\'s handlers', () => {
  it('has one for each of the four writes, each with both callbacks', () => {
    expect(Object.keys(manageOutbox).sort()).toEqual(['capacity', 'create', 'delete', 'update']);
    for (const handler of Object.values(manageOutbox)) {
      expect(handler.onDone).toEqual(expect.any(Function));
      expect(handler.onRejected).toEqual(expect.any(Function));
    }
  });

  it('show the sentence and do not throw when no screen has bound a client yet (a restart)', () => {
    expect(() => manageOutbox.update.onRejected?.(entry('update', '/events/1'), { status: 403, message: 'This is not your event.' })).not.toThrow();
    expect(toastMessage()).toBe('This is not your event.');
    expect(() => manageOutbox.update.onDone?.(entry('update', '/events/1'), wire(1))).not.toThrow();
  });
});

describe('making an event', () => {
  it('shows a temporary row at once, saves the write, and says what it saved', async () => {
    const client = cached();
    const id = await requestCreate({ client, body: BODY, person: ME });
    expect(id).toBe('entry-1');
    expect(ids(client)).toEqual([-1, 3, 1]);
    expect(rowFor(client, -1)).toMatchObject({ name: 'Quiz night', created_by: ME });
    expect(enqueueMock).toHaveBeenCalledWith(expect.objectContaining({ module: 'event', kind: 'create', method: 'POST', path: '/events', body: BODY }));
  });

  it('gives the next temporary row an id below the last', async () => {
    const client = cached();
    enqueueMock.mockResolvedValueOnce('entry-1').mockResolvedValueOnce('entry-2');
    await requestCreate({ client, body: BODY, person: ME });
    await requestCreate({ client, body: { ...BODY, name: 'Second' }, person: ME });
    expect(ids(client)).toEqual([-2, -1, 3, 1]);
  });

  it('turns the temporary row into the real event, and gives it a detail, when the server answers', async () => {
    const client = cached();
    await requestCreate({ client, body: BODY, person: ME });
    manageOutbox.create.onDone?.(entry('create', '/events', BODY), wire(9, { name: 'Quiz night' }));
    expect(ids(client)).toEqual([9, 3, 1]);
    expect((client.getQueryData(eventDetailKey(9)) as { data: EventItem }).data.name).toBe('Quiz night');
  });

  it('takes the temporary row away, and says why, when the server refuses it', async () => {
    const client = cached();
    await requestCreate({ client, body: BODY, person: ME });
    manageOutbox.create.onRejected?.(entry('create', '/events', BODY), { status: 422, message: 'Please check the form.', fields: { name: ['That name is taken.'] } });
    expect(ids(client)).toEqual([3, 1]);
    expect(toastMessage()).toBe('That name is taken.');
  });

  it('finds the temporary row of a write the phone saved before it restarted', async () => {
    const client = cached();
    await requestCreate({ client, body: BODY, person: ME });
    resetManageState();
    // The client is bound again by the next screen; the saved row is still in the cache.
    bindManageClient(client);
    manageOutbox.create.onRejected?.(entry('create', '/events', BODY), { status: 409, message: 'Nope.' });
    expect(ids(client)).toEqual([3, 1]);
  });

  it('takes the row away and says so when the phone could not save the write', async () => {
    const client = cached();
    enqueueMock.mockRejectedValueOnce(new Error('disk full'));
    expect(await requestCreate({ client, body: BODY, person: ME })).toBeNull();
    expect(ids(client)).toEqual([3, 1]);
    expect(toastMessage()).toBe("We couldn't save that on this phone. Try again.");
  });
});

describe('changing an event', () => {
  it('shows the new values at once in the list and the detail, and sends only the body', async () => {
    const client = cached();
    const event = rowOf(1);
    expect(await requestUpdate({ client, event, body: { name: 'Renamed', max_participants: 12 } })).toBe('entry-1');
    expect(rowFor(client, 1)).toMatchObject({ name: 'Renamed', max_participants: 12, seats_left: 10 });
    expect((client.getQueryData(eventDetailKey(1)) as { data: EventItem }).data.name).toBe('Renamed');
    expect(enqueueMock).toHaveBeenCalledWith(expect.objectContaining({ kind: 'update', method: 'PATCH', path: '/events/1', body: { name: 'Renamed', max_participants: 12 } }));
  });

  it('writes the answer of the server over the row when it accepts', async () => {
    const client = cached();
    await requestUpdate({ client, event: rowOf(1), body: { name: 'Renamed' } });
    manageOutbox.update.onDone?.(entry('update', '/events/1'), { ...wire(1), name: 'Renamed by the server' });
    expect(rowFor(client, 1).name).toBe('Renamed by the server');
  });

  it('puts the event back exactly, and says why, when the server refuses', async () => {
    const client = cached();
    const before = rowFor(client, 1);
    await requestUpdate({ client, event: before, body: { name: 'Renamed', visibility: 'Private' } });
    manageOutbox.update.onRejected?.(entry('update', '/events/1'), { status: 403, message: 'You cannot change this event.' });
    expect(rowFor(client, 1)).toEqual(before);
    expect(toastMessage()).toBe('You cannot change this event.');
  });
});

describe('giving an event more places', () => {
  it('shows the places and the places left at once, and sends the number', async () => {
    const client = cached();
    await requestCapacity({ client, event: rowOf(1), places: 25 });
    expect(rowFor(client, 1)).toMatchObject({ max_participants: 25, seats_left: 23 });
    expect(enqueueMock).toHaveBeenCalledWith(expect.objectContaining({ kind: 'capacity', method: 'PATCH', path: '/events/1/capacity', body: { max_participants: 25 } }));
  });

  it('goes back to the places it had, with the server\'s sentence, when the number is refused', async () => {
    const client = cached();
    await requestCapacity({ client, event: rowOf(1), places: 3 });
    manageOutbox.capacity.onRejected?.(entry('capacity', '/events/1/capacity'), {
      status: 422,
      message: 'Please check the form.',
      fields: { max_participants: ['New capacity (3) cannot be less than current participants (4).'] },
    });
    expect(rowFor(client, 1)).toMatchObject({ max_participants: 10, seats_left: 8 });
    expect(toastMessage()).toBe('New capacity (3) cannot be less than current participants (4).');
  });

  it('takes the answer of the server', async () => {
    const client = cached();
    await requestCapacity({ client, event: rowOf(1), places: 25 });
    manageOutbox.capacity.onDone?.(entry('capacity', '/events/1/capacity'), { ...wire(1), max_participants: 25, seats_left: 23 });
    expect(rowFor(client, 1).max_participants).toBe(25);
  });
});

describe('deleting an event', () => {
  it('takes it out of every list at once', async () => {
    const client = cached();
    await requestDelete({ client, event: rowOf(1) });
    expect(ids(client)).toEqual([3]);
    expect(enqueueMock).toHaveBeenCalledWith(expect.objectContaining({ kind: 'delete', method: 'DELETE', path: '/events/1' }));
  });

  it('brings it back where it was, with the server\'s sentence, when the server refuses', async () => {
    const client = cached();
    await requestDelete({ client, event: rowOf(3) });
    manageOutbox.delete.onRejected?.(entry('delete', '/events/3'), { status: 403, message: 'Only the person who made it can delete it.' });
    expect(ids(client)).toEqual([3, 1]);
    expect(toastMessage()).toBe('Only the person who made it can delete it.');
  });

  it('leaves it gone when the server cannot find it: that is what the person wanted', async () => {
    const client = cached();
    await requestDelete({ client, event: rowOf(1) });
    manageOutbox.delete.onRejected?.(entry('delete', '/events/1'), { status: 404, message: 'We could not find that event.' });
    expect(ids(client)).toEqual([3]);
    expect(toastMessage()).toBe('We could not find that event.');
  });

  it('puts the rows back when the phone could not save the write', async () => {
    const client = cached();
    enqueueMock.mockRejectedValueOnce(new Error('disk full'));
    expect(await requestDelete({ client, event: rowOf(1) })).toBeNull();
    expect(ids(client)).toEqual([3, 1]);
    expect(toastMessage()).toBe("We couldn't save that on this phone. Try again.");
  });
});
