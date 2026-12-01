/**
 * The calls of the module: every read and write goes to the path of its parity row, with the query, the body and the
 * Idempotency-Key the portal's route expects, and every answer is checked before a screen sees it.
 */
import { api } from '@/lib/api';

import {
  PAGE_SIZE,
  createBatch,
  deleteBatch,
  fetchBatch,
  fetchBatchPage,
  fetchCurrent,
  fetchEmployees,
  fetchLog,
  fetchMine,
  updateBatch,
} from '../api';
import { detailJson, seedBatches, summaryJson } from '../testing/portal';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn(), upload: jest.fn() } };
});

const mocked = api as unknown as Record<'get' | 'post' | 'put' | 'patch' | 'delete' | 'upload', jest.Mock>;
const [batch] = seedBatches();
const KEY = 'key-of-this-write';
const BODY = { month: '2026-11', entries: [{ employee_id: 101, mention_count: 3 }] };

beforeEach(() => {
  for (const verb of Object.values(mocked)) verb.mockReset();
});

describe('the reads', () => {
  it('reads the log answer with the signal of the query', async () => {
    mocked.get.mockResolvedValue({ data: { default_month: '2026-11', recent: [summaryJson(batch)] }, meta: {} });
    const signal = new AbortController().signal;

    const log = await fetchLog(signal);

    expect(mocked.get).toHaveBeenCalledWith('/ta-mentions', { signal });
    expect(log.default_month).toBe('2026-11');
    expect(log.recent.map((item) => item.id)).toEqual([batch.id]);
  });

  it('refuses an answer that is not the contract, so a screen never sees it', async () => {
    mocked.get.mockResolvedValue({ data: null, meta: {} });
    await expect(fetchLog()).rejects.toThrow();
    await expect(fetchBatch(7)).rejects.toThrow();
    await expect(fetchMine()).rejects.toThrow();
    await expect(fetchCurrent()).rejects.toThrow();
  });

  it('asks for the people with the typed text, trimmed, and for all of them when it is empty', async () => {
    mocked.get.mockResolvedValue({ data: [], meta: {} });

    await fetchEmployees('  test  ');

    expect(mocked.get).toHaveBeenLastCalledWith('/ta-mentions/employees', { query: { q: 'test' }, signal: undefined });
    await fetchEmployees('   ');
    expect(mocked.get).toHaveBeenLastCalledWith('/ta-mentions/employees', { query: undefined, signal: undefined });
  });

  it('sends at most 100 characters of the text: that is all the server reads', async () => {
    mocked.get.mockResolvedValue({ data: [], meta: {} });

    await fetchEmployees(`x${'y'.repeat(150)}`);

    expect(mocked.get).toHaveBeenLastCalledWith('/ta-mentions/employees', { query: { q: `x${'y'.repeat(99)}` }, signal: undefined });
  });

  it('reads My mentions and the current total from their own paths', async () => {
    mocked.get.mockResolvedValueOnce({ data: { monthly_summary: [], history: [], current_period_total: 0, current_period: 'December 2026', period_label: 'Nov 21 - Dec 20, 2026' }, meta: {} });
    mocked.get.mockResolvedValueOnce({ data: { has_data: false, total: 0, month: null, month_name: null, period_label: null }, meta: {} });
    const signal = new AbortController().signal;

    const mine = await fetchMine(signal);
    const current = await fetchCurrent(signal);

    expect(mocked.get).toHaveBeenNthCalledWith(1, '/ta-mentions/mine', { signal });
    expect(mocked.get).toHaveBeenNthCalledWith(2, '/ta-mentions/current', { signal });
    expect(mine.current_period).toBe('December 2026');
    expect(current.has_data).toBe(false);
  });

  it(`asks for a page of ${PAGE_SIZE} batches and turns the page number into the next cursor`, async () => {
    expect(PAGE_SIZE).toBe(20);
    const rows = Array.from({ length: 20 }, (_, index) => summaryJson({ ...batch, id: index + 1 }));
    mocked.get.mockResolvedValueOnce({ data: rows, meta: { page: 1, per_page: 20, total: 45 } });
    const signal = new AbortController().signal;

    const first = await fetchBatchPage(1, signal);

    expect(mocked.get).toHaveBeenLastCalledWith('/ta-mentions/batches', { query: { page: 1 }, signal });
    expect(first.data).toHaveLength(20);
    expect(first.meta).toMatchObject({ page: 1, per_page: 20, total: 45, next_cursor: '2', has_more: true });

    // The last page that holds anything: 45 batches end on page 3.
    mocked.get.mockResolvedValueOnce({ data: rows.slice(0, 5), meta: { page: 3, per_page: 20, total: 45 } });
    const last = await fetchBatchPage(3, signal);
    expect(last.meta).toMatchObject({ next_cursor: null, has_more: false });
  });

  it('judges a page by its size when the server did not say how many there are', async () => {
    mocked.get.mockResolvedValueOnce({ data: Array.from({ length: 20 }, (_, index) => summaryJson({ ...batch, id: index + 1 })), meta: { page: 1, per_page: 20 } });
    await expect(fetchBatchPage(1)).resolves.toMatchObject({ meta: { has_more: true, next_cursor: '2' } });

    mocked.get.mockResolvedValueOnce({ data: [summaryJson(batch)], meta: { page: 1, per_page: 20 } });
    await expect(fetchBatchPage(1)).resolves.toMatchObject({ meta: { has_more: false, next_cursor: null } });
  });

  it('reads one batch by its id', async () => {
    mocked.get.mockResolvedValue({ data: detailJson(batch), meta: {} });

    const detail = await fetchBatch(batch.id);

    expect(mocked.get).toHaveBeenCalledWith(`/ta-mentions/batches/${batch.id}`, { signal: undefined });
    expect(detail.entries.length).toBe(batch.entries.length);
  });
});

describe('the writes', () => {
  it('posts a new batch with the Idempotency-Key the server asks for', async () => {
    mocked.post.mockResolvedValue({ data: { batch: detailJson(batch) }, meta: {} });

    const created = await createBatch(BODY, KEY);

    expect(mocked.post).toHaveBeenCalledWith('/ta-mentions', BODY, { idempotencyKey: KEY });
    expect(created.id).toBe(batch.id);
  });

  it('lets the client make a key when the screen has none', async () => {
    mocked.post.mockResolvedValue({ data: { batch: detailJson(batch) }, meta: {} });

    await createBatch(BODY);

    expect(mocked.post).toHaveBeenCalledWith('/ta-mentions', BODY, { idempotencyKey: undefined });
  });

  it('refuses an answer that holds no batch, so a lost batch is not reported as posted', async () => {
    mocked.post.mockResolvedValue({ data: { batch: { id: 'new' } }, meta: {} });
    await expect(createBatch(BODY, KEY)).rejects.toThrow();
  });

  it('sends an edit to the batch, with the same body as a new batch', async () => {
    mocked.patch.mockResolvedValue({ data: { batch: detailJson(batch) }, meta: {} });

    const saved = await updateBatch(batch.id, BODY, KEY);

    expect(mocked.patch).toHaveBeenCalledWith(`/ta-mentions/batches/${batch.id}`, BODY, { idempotencyKey: KEY });
    expect(saved.id).toBe(batch.id);
  });

  it('deletes a batch and answers nothing, whatever the server wrote', async () => {
    mocked.delete.mockResolvedValue({ data: null, meta: {} });

    await expect(deleteBatch(batch.id, KEY)).resolves.toBeUndefined();

    expect(mocked.delete).toHaveBeenCalledWith(`/ta-mentions/batches/${batch.id}`, { idempotencyKey: KEY });
  });
});
