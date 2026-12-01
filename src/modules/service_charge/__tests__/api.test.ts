/**
 * The calls of the service charge module against a mocked API client (acceptance 7: "mappers", and the writes against the
 * contract): the paths, the methods, the query, the Idempotency-Key of every write, and that each answer is read through its schema.
 */
import { api } from '@/lib/api';

import { CURRENT_PATH, MANAGE_PATH, SAVE_TIMEOUT_MS, SERVICE_CHARGE_PATH, deleteMonth, fetchCurrent, fetchManagePage, fetchServiceCharge, saveMonth } from '../api';
import { MANAGE_CAP } from '../keys';
import { PEOPLE, createPortal, currentJson, manageJson, seedMonths, summaryJson } from '../testing/portal';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn(), post: jest.fn(), delete: jest.fn() } };
});

const mocked = api as unknown as Record<'get' | 'post' | 'delete', jest.Mock>;
const KEY = 'key-of-this-write';
const portal = createPortal();
const [november, october] = seedMonths();

beforeEach(() => {
  for (const verb of Object.values(mocked)) verb.mockReset();
});

describe('the reads', () => {
  it('reads the last six months, the latest, this month and the manage rule', async () => {
    mocked.get.mockResolvedValue({ data: summaryJson(portal, true), meta: {} });
    const signal = new AbortController().signal;

    const result = await fetchServiceCharge(signal);

    expect(mocked.get).toHaveBeenCalledWith(SERVICE_CHARGE_PATH, { signal });
    expect(result.data).toMatchObject({ can_manage: true, latest: { month: '2026-11', amount: 1500.5 } });
    expect(result.data.months).toHaveLength(6);
    expect(result.data.months[1].month).toBe('2026-10');
  });

  it('reads the first paint from its own path, and nothing recorded as has_data false', async () => {
    mocked.get.mockResolvedValueOnce({ data: currentJson(portal), meta: {} });

    const result = await fetchCurrent();

    expect(mocked.get).toHaveBeenCalledWith(CURRENT_PATH, { signal: undefined });
    expect(result.data).toEqual({ has_data: true, month: '2026-11', month_name: 'November 2026', amount: 1500.5, currency: 'USD' });

    mocked.get.mockResolvedValueOnce({ data: currentJson(createPortal({ months: [] })), meta: {} });
    await expect(fetchCurrent()).resolves.toMatchObject({ data: { has_data: false } });
  });

  it('refuses an answer that is not the contract (a screen never sees it)', async () => {
    mocked.get.mockResolvedValue({ data: { latest: { amount: 'lots' } }, meta: {} });
    await expect(fetchServiceCharge()).rejects.toThrow();
    await expect(fetchCurrent()).rejects.toThrow();
  });

  it('asks for one page of the manage list by its number, even the first', async () => {
    mocked.get.mockResolvedValue({ data: [manageJson(portal, november), manageJson(portal, october)], meta: { page: 2, per_page: 12, total: 14 } });
    const signal = new AbortController().signal;

    const result = await fetchManagePage(2, signal);

    expect(mocked.get).toHaveBeenCalledWith(MANAGE_PATH, { query: { page: 2 }, signal });
    expect(result.data).toHaveLength(2);
    expect(result.data[0].updated_by).toEqual(PEOPLE.hod);
    expect(result.meta).toEqual({ page: 2, per_page: 12, total: 14 });

    await fetchManagePage(1);
    expect(mocked.get).toHaveBeenLastCalledWith(MANAGE_PATH, { query: { page: 1 }, signal: undefined });
  });

  it('refuses a manage page without its paging', async () => {
    mocked.get.mockResolvedValue({ data: [], meta: {} });
    await expect(fetchManagePage(1)).rejects.toThrow();
  });
});

describe('the writes', () => {
  it('saves a month with POST, the body the server validates, the Idempotency-Key it is given and a longer wait', async () => {
    mocked.post.mockResolvedValue({ data: { charge: manageJson(portal, november), created: false }, meta: {} });
    const body = { month: '2026-11', amount: 1550.25, notes: 'Only the note is new' };

    const answer = await saveMonth(body, KEY);

    expect(mocked.post).toHaveBeenCalledWith(
      MANAGE_PATH,
      { month: '2026-11', amount: 1550.25, notes: 'Only the note is new' },
      { idempotencyKey: KEY, timeoutMs: SAVE_TIMEOUT_MS },
    );
    expect(answer.created).toBe(false);
    expect(answer.charge.month).toBe('2026-11');
  });

  it('waits longer for a save than the client does by default, because the server tells every staff member before it answers', async () => {
    // The client gives up after 20 s (src/lib/api/client.ts). A save that told everybody and then looked failed is worse than a
    // longer "Saving...". The delete tells nobody and keeps the default: its options carry no time limit.
    expect(SAVE_TIMEOUT_MS).toBeGreaterThan(20_000);
    await deleteMonth(100, KEY);
    expect(mocked.delete).toHaveBeenCalledWith(`${MANAGE_PATH}/100`, { idempotencyKey: KEY });
  });

  it('deletes a month by its id with DELETE and the key', async () => {
    mocked.delete.mockResolvedValue({ data: null, meta: {} });

    await expect(deleteMonth(100, KEY)).resolves.toBeUndefined();

    expect(mocked.delete).toHaveBeenCalledWith(`${MANAGE_PATH}/100`, { idempotencyKey: KEY });
  });

  it('leaves the key empty when none is given, so the client makes a new one for the write', async () => {
    mocked.post.mockResolvedValue({ data: { charge: manageJson(portal, november), created: true }, meta: {} });
    mocked.delete.mockResolvedValue({ data: null, meta: {} });

    await saveMonth({ month: '2026-12', amount: 1600, notes: '' });
    expect(mocked.post).toHaveBeenLastCalledWith(MANAGE_PATH, { month: '2026-12', amount: 1600, notes: '' }, { idempotencyKey: undefined, timeoutMs: SAVE_TIMEOUT_MS });
    await deleteMonth(99);
    expect(mocked.delete).toHaveBeenLastCalledWith(`${MANAGE_PATH}/99`, { idempotencyKey: undefined });
  });

  it('refuses an answer of a save that does not carry the saved month', async () => {
    mocked.post.mockResolvedValue({ data: { created: true }, meta: {} });
    await expect(saveMonth({ month: '2026-12', amount: 1600, notes: '' }, KEY)).rejects.toThrow();
  });
});

describe('the paths', () => {
  it('are the ones of the route file, relative to /api/v1', () => {
    expect(SERVICE_CHARGE_PATH).toBe('/service-charge');
    expect(CURRENT_PATH).toBe('/service-charge/current');
    expect(MANAGE_PATH).toBe('/admin/service-charge');
  });

  it('name the capability the manager routes need', () => {
    expect(MANAGE_CAP).toBe('service_charge.manage');
  });
});
