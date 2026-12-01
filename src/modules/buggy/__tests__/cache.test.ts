import { QueryClient } from '@tanstack/react-query';

import { capture, findInLists, latestCountsRaw, patchRequest, putRequest, restore } from '../cache';
import { inboxRequestsKey, openRequestKey, requestDetailKey, requestListKey } from '../keys';
import { parseRequest } from '../schemas';
import { GARDENERS, rawRequest } from '../testing/portal';
import type { BuggyRequest } from '../types';

function request(id: number, overrides: Record<string, unknown> = {}): BuggyRequest {
  const parsed = parseRequest(rawRequest({ id, ...overrides }));
  if (!parsed) throw new Error('not a request');
  return parsed;
}

const COUNTS = { all: 2, pending: 1, assigned: 1, in_progress: 0, completed: 0, cancelled: 0 };

function seeded() {
  const client = new QueryClient();
  const list = (rows: BuggyRequest[], counts: unknown = COUNTS) => ({ pages: [{ data: rows, meta: { counts } }], pageParams: [undefined] });
  client.setQueryData(requestListKey('all'), list([request(1), request(2, { status: 'assigned' })]), { updatedAt: 100 });
  client.setQueryData(requestListKey('pending'), list([request(1)], { ...COUNTS, all: 3 }), { updatedAt: 200 });
  client.setQueryData(openRequestKey(), { data: [request(1), request(2, { status: 'assigned' })], meta: {} });
  client.setQueryData(inboxRequestsKey(), { data: [request(1)], meta: {} });
  client.setQueryData(requestDetailKey(1), { data: request(1, { assignees: GARDENERS }), meta: {} });
  return client;
}

const rowsOf = (client: QueryClient, key: readonly unknown[]) => {
  const data = client.getQueryData(key as never) as { pages?: { data: BuggyRequest[] }[]; data?: BuggyRequest[] };
  return data.pages ? data.pages[0].data : (data.data ?? []);
};

describe('patchRequest', () => {
  it('changes the request in every list, in the open and Inbox rows, and in its detail, and in no other request', () => {
    const client = seeded();
    patchRequest(client, 1, { status: 'cancelled', is_open: false });

    for (const key of [requestListKey('all'), requestListKey('pending'), openRequestKey(), inboxRequestsKey()]) {
      expect(rowsOf(client, key).find((row) => row.id === 1)).toMatchObject({ status: 'cancelled', is_open: false });
    }
    expect(rowsOf(client, requestListKey('all')).find((row) => row.id === 2)).toMatchObject({ status: 'assigned' });
    expect((client.getQueryData(requestDetailKey(1)) as { data: BuggyRequest }).data).toMatchObject({ status: 'cancelled' });
  });

  it('keeps the age of a query, so a tap does not make a list look freshly fetched', () => {
    const client = seeded();
    patchRequest(client, 1, { status: 'cancelled' });
    expect(client.getQueryState(requestListKey('all'))?.dataUpdatedAt).toBe(100);
  });

  it('leaves a list that does not hold the request, and the cache of a request it does not know, alone', () => {
    const client = seeded();
    const before = client.getQueryData(requestListKey('pending'));
    patchRequest(client, 2, { status: 'completed' });
    expect(client.getQueryData(requestListKey('pending'))).toBe(before);
    expect(() => patchRequest(client, 99, { status: 'completed' })).not.toThrow();
  });
});

describe('capture and restore', () => {
  it('put every list and the detail back exactly as they were', () => {
    const client = seeded();
    const before = capture(client, 1);
    patchRequest(client, 1, { status: 'cancelled' });
    expect(rowsOf(client, requestListKey('all'))[0].status).toBe('cancelled');

    restore(client, before);
    expect(rowsOf(client, requestListKey('all'))[0].status).toBe('pending');
    expect(rowsOf(client, openRequestKey())[0].status).toBe('pending');
    expect((client.getQueryData(requestDetailKey(1)) as { data: BuggyRequest }).data.status).toBe('pending');
  });

  it('capture holds the detail only for the id it is asked about', () => {
    const client = seeded();
    expect(capture(client).some(([key]) => key[1] === 'detail')).toBe(false);
    expect(capture(client, 1).some(([key]) => key[1] === 'detail')).toBe(true);
    expect(capture(client, 7).some(([key]) => key[1] === 'detail')).toBe(false);
  });
});

describe('putRequest', () => {
  it('puts the server answer over the row in every list and into the detail', () => {
    const client = seeded();
    putRequest(client, request(2, { status: 'in_progress', notes: 'On the way' }));
    expect(rowsOf(client, requestListKey('all'))[1]).toMatchObject({ status: 'in_progress', notes: 'On the way' });
    expect((client.getQueryData(requestDetailKey(2)) as { data: BuggyRequest }).data).toMatchObject({ status: 'in_progress' });
  });

  it('keeps the people the detail already knew: the answer of a write has none', () => {
    const client = seeded();
    putRequest(client, request(1, { status: 'assigned' }));
    const detail = (client.getQueryData(requestDetailKey(1)) as { data: BuggyRequest }).data;
    expect(detail.assignees?.map((person) => person.id)).toEqual(GARDENERS.map((person) => person.id));
    // A list row never carries them.
    expect(rowsOf(client, requestListKey('all'))[0].assignees).toBeUndefined();
  });

  it('makes the detail of a request that was not cached yet (a new one)', () => {
    const client = seeded();
    putRequest(client, request(55));
    expect((client.getQueryData(requestDetailKey(55)) as { data: BuggyRequest }).data.id).toBe(55);
  });
});

describe('findInLists', () => {
  it('finds a request in any list the phone holds, including the open and Inbox rows', () => {
    const client = seeded();
    expect(findInLists(client, 2)?.id).toBe(2);
    expect(findInLists(client, 99)).toBeUndefined();
    const other = new QueryClient();
    other.setQueryData(inboxRequestsKey(), { data: [request(8)], meta: {} });
    expect(findInLists(other, 8)?.id).toBe(8);
  });
});

describe('latestCountsRaw', () => {
  it('is the counts of the freshest list, the same object until a list is fetched again', () => {
    const client = seeded();
    const first = latestCountsRaw(client);
    expect(first).toMatchObject({ all: 3 });
    expect(latestCountsRaw(client)).toBe(first);
  });

  it('is null when no list has any, and ignores the lists that are not infinite', () => {
    const client = new QueryClient();
    expect(latestCountsRaw(client)).toBeNull();
    client.setQueryData(openRequestKey(), { data: [request(1)], meta: { counts: COUNTS } });
    client.setQueryData(requestListKey('all'), { pages: [{ data: [], meta: {} }], pageParams: [undefined] });
    expect(latestCountsRaw(client)).toBeNull();
  });
});
