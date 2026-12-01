import { api } from '@/lib/api';

import { LOG_PAGE_SIZE, SEARCH_MAX_LENGTH, fetchSigninLogPage, fetchTrail, fetchUserLogPage, logQuery } from '../api';
import { signinLog, trailEntry, userLog } from '../testing/fixtures';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn() } };
});

const get = (api as unknown as { get: jest.Mock }).get;

beforeEach(() => {
  get.mockReset();
});

describe('logQuery', () => {
  it('asks for a page of 25 and leaves out an empty search and a missing cursor', () => {
    expect(LOG_PAGE_SIZE).toBe(25);
    expect(logQuery('')).toEqual({ q: undefined, cursor: undefined, limit: 25 });
    expect(logQuery('   ')).toEqual({ q: undefined, cursor: undefined, limit: 25 });
  });

  it('trims the search and passes the cursor on', () => {
    expect(logQuery('  Test  ', 'abc')).toEqual({ q: 'Test', cursor: 'abc', limit: 25 });
  });

  it('cuts a search to what the server takes', () => {
    expect(SEARCH_MAX_LENGTH).toBe(100);
    expect(logQuery('x'.repeat(150)).q).toHaveLength(100);
  });
});

describe('the calls', () => {
  it('reads one page of the user log with q, cursor and limit, and checks the rows', async () => {
    get.mockResolvedValue({ data: [userLog(2), userLog(1)], meta: { next_cursor: 'c2', has_more: true } });
    const signal = new AbortController().signal;

    const page = await fetchUserLogPage('person', 'c1', signal);

    expect(get).toHaveBeenCalledWith('/admin/activity-log', { query: { q: 'person', cursor: 'c1', limit: 25 }, signal });
    expect(page.data.map((row) => row.id)).toEqual([102, 101]);
    expect(page.meta).toEqual({ next_cursor: 'c2', has_more: true });
  });

  it('reads one page of the sign-in log', async () => {
    get.mockResolvedValue({ data: [signinLog(1)], meta: { next_cursor: null, has_more: false } });

    const page = await fetchSigninLogPage('', undefined);

    expect(get).toHaveBeenCalledWith('/admin/signin-log', { query: { q: undefined, cursor: undefined, limit: 25 }, signal: undefined });
    expect(page.data[0]).toMatchObject({ id: 201, staff_id: 'TP9001' });
  });

  it('reads one trail by type and id', async () => {
    get.mockResolvedValue({ data: { entries: [trailEntry(1)] }, meta: {} });

    const entries = await fetchTrail({ type: 'attendance_sheet', id: '42' });

    expect(get).toHaveBeenCalledWith('/admin/activity-trail/attendance_sheet/42', { signal: undefined });
    expect(entries).toHaveLength(1);
    expect(entries[0].at_label).toBe('10 Nov 2026, 10:01:00');
  });

  it('refuses answers that are not the contract, so a screen never sees them', async () => {
    get.mockResolvedValue({ data: { rows: [] }, meta: {} });
    await expect(fetchUserLogPage('', undefined)).rejects.toThrow();
    await expect(fetchSigninLogPage('', undefined)).rejects.toThrow();
    get.mockResolvedValue({ data: [], meta: {} });
    await expect(fetchTrail({ type: 'trip', id: '1' })).rejects.toThrow();
  });
});
