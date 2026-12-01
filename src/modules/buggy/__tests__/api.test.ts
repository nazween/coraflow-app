import { api } from '@/lib/api';

import { CANCEL_KIND, CREATE_KIND, UPDATE_KIND, cancelEntry, createEntry, fetchPendingRequests, fetchRequest, fetchRequests, updateEntry } from '../api';
import { rawRequest } from '../testing/portal';

let mockGet: jest.SpyInstance;

beforeEach(() => {
  mockGet = jest.spyOn(api, 'get');
});
afterEach(() => {
  mockGet.mockRestore();
});

describe('the writes are outbox entries of this module', () => {
  it('builds a create with the body as it is', () => {
    expect(createEntry({ reason: 'Fix it', priority: 'urgent', location: 'Test Jetty' })).toEqual({
      module: 'buggy',
      kind: CREATE_KIND,
      method: 'POST',
      path: '/buggy-requests',
      body: { reason: 'Fix it', priority: 'urgent', location: 'Test Jetty' },
    });
  });

  it('builds a cancel with no body', () => {
    expect(cancelEntry(12)).toEqual({ module: 'buggy', kind: CANCEL_KIND, method: 'POST', path: '/buggy-requests/12/cancel' });
  });

  it('builds an update as a PATCH with only what was changed', () => {
    expect(updateEntry(12, { status: 'assigned', assigned_to: 9021 })).toEqual({
      module: 'buggy',
      kind: UPDATE_KIND,
      method: 'PATCH',
      path: '/buggy-requests/12',
      body: { status: 'assigned', assigned_to: 9021 },
    });
  });
});

describe('the reads', () => {
  const signal = new AbortController().signal;

  it('asks for a page of requests, leaving the status out for All, and reads the rows and the counts', async () => {
    const counts = { all: 1, pending: 1, assigned: 0, in_progress: 0, completed: 0, cancelled: 0 };
    mockGet.mockResolvedValue({ data: [rawRequest({ id: 1 }), { broken: true }], meta: { next_cursor: 'c2', has_more: true, counts } });

    const page = await fetchRequests('all', undefined, signal);
    expect(mockGet).toHaveBeenCalledWith('/buggy-requests', { query: { status: undefined, cursor: undefined, limit: 25 }, signal });
    expect(page.data.map((request) => request.id)).toEqual([1]);
    expect(page.meta).toMatchObject({ next_cursor: 'c2', has_more: true, counts });
  });

  it('asks for one status and the next page by its cursor', async () => {
    mockGet.mockResolvedValue({ data: [], meta: {} });
    await fetchRequests('in_progress', 'c2', signal);
    expect(mockGet).toHaveBeenCalledWith('/buggy-requests', { query: { status: 'in_progress', cursor: 'c2', limit: 25 }, signal });
  });

  it('asks for the first three pending requests for the Inbox', async () => {
    mockGet.mockResolvedValue({ data: [], meta: {} });
    await fetchPendingRequests(signal);
    expect(mockGet).toHaveBeenCalledWith('/buggy-requests', { query: { status: 'pending', cursor: undefined, limit: 3 }, signal });
  });

  it('reads one request with its assignees, and refuses an answer that is not one', async () => {
    mockGet.mockResolvedValueOnce({ data: { ...rawRequest({ id: 5 }), assignees: [] }, meta: {} });
    const found = await fetchRequest(5, signal);
    expect(mockGet).toHaveBeenCalledWith('/buggy-requests/5', { signal });
    expect(found.data).toMatchObject({ id: 5, assignees: [] });

    mockGet.mockResolvedValueOnce({ data: { nonsense: true }, meta: {} });
    await expect(fetchRequest(6, signal)).rejects.toThrow("We couldn't read that answer");
  });
});
