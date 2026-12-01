/**
 * The calls of the module: the READ and WRITE unions of the gateway, nested input as base64url JSON, the outbox entry of a saved line,
 * and the parsed reads.
 */
import { api } from '@/lib/api';

import {
  ENTRY_SAVE_KIND,
  FSMS_READ_ACTIONS,
  FSMS_WRITE_ACTIONS,
  deleteEntry,
  encodeInput,
  evaluateValues,
  fetchBoard,
  fetchDayLog,
  fetchRecord,
  fetchSheet,
  fsmsBootstrap,
  fsmsRead,
  fsmsWrite,
  readQuery,
  rejectRecord,
  reopenRecord,
  saveEntryEntry,
  submitRecord,
  verifyRecord,
} from '../api';
import { FORMS, OUTLETS, decodeInput, rawBoard, rawRecordAnswer } from '../board/testing/fixtures';

let mockGet: jest.SpyInstance;
let mockPost: jest.SpyInstance;

beforeEach(() => {
  mockGet = jest.spyOn(api, 'get');
  mockPost = jest.spyOn(api, 'post');
});
afterEach(() => {
  mockGet.mockRestore();
  mockPost.mockRestore();
});

describe('the allow-lists of the gateway', () => {
  it('are the READ and WRITE unions of the plan, in full', () => {
    expect(FSMS_READ_ACTIONS).toEqual(['board', 'evaluate', 'record', 'day_log', 'report', 'sheet', 'settings_get', 'access_list']);
    expect(FSMS_WRITE_ACTIONS).toEqual(['save_entry', 'delete_entry', 'submit', 'verify', 'reject', 'reopen', 'settings_save', 'access_save']);
  });
});

describe('nested input travels as base64url JSON', () => {
  it('encodes the JSON text, in UTF-8, with - and _ and no padding', () => {
    expect(encodeInput({ outlet_id: 2 })).toBe('eyJvdXRsZXRfaWQiOjJ9');
    const odd = { data: { food: 'Crème brûlée ~ ??? >>> 魚 🐟', note: '' } };
    const encoded = encodeInput(odd);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))).toEqual(odd);
  });

  it('round-trips every length (the padding cases)', () => {
    for (let length = 0; length < 12; length += 1) {
      const value = { v: 'x'.repeat(length) };
      expect(JSON.parse(Buffer.from(encodeInput(value), 'base64url').toString('utf8'))).toEqual(value);
    }
  });

  it('keeps text, numbers and ticks as plain query parameters, and puts anything nested in one `input`', () => {
    const query = readQuery({ form: 'temp_log', outlet_id: 2, unit_id: null, date: undefined, record_id: 5, data: { actual_temp: '4.5', ok: true, items: [1, 2] } });
    expect(Object.keys(query).sort()).toEqual(['form', 'input', 'outlet_id', 'record_id', 'unit_id']);
    expect(query).toMatchObject({ form: 'temp_log', outlet_id: 2, unit_id: null, record_id: 5 });
    expect(decodeInput(query.input as string)).toEqual({ data: { actual_temp: '4.5', ok: true, items: [1, 2] } });
  });

  it('adds no `input` when nothing is nested', () => {
    expect(readQuery({ outlet_id: 2, date: '2026-11-22' })).toEqual({ outlet_id: 2, date: '2026-11-22' });
  });
});

describe('fsmsRead and fsmsWrite', () => {
  const signal = new AbortController().signal;

  it('reads one action with its input as the query string', async () => {
    mockGet.mockResolvedValue({ data: {}, meta: {} });
    await fsmsRead('board', { outlet_id: 2, date: '2026-11-22' }, { signal });
    expect(mockGet).toHaveBeenCalledWith('/fsms/read/board', { query: { outlet_id: 2, date: '2026-11-22' }, signal });
  });

  it('sends the values of evaluate in `input`', async () => {
    mockGet.mockResolvedValue({ data: {}, meta: {} });
    await fsmsRead('evaluate', { form: 'temp_log', outlet_id: 2, unit_id: 7, date: '2026-11-22', data: { actual_temp: '9' } });
    const [path, options] = mockGet.mock.calls[0];
    expect(path).toBe('/fsms/read/evaluate');
    expect(options.query).toMatchObject({ form: 'temp_log', outlet_id: 2, unit_id: 7, date: '2026-11-22' });
    expect(decodeInput(options.query.input)).toEqual({ data: { actual_temp: '9' } });
  });

  it('reads the admin actions with no input at all', async () => {
    mockGet.mockResolvedValue({ data: {}, meta: {} });
    await fsmsRead('settings_get', {});
    await fsmsRead('access_list', {});
    expect(mockGet.mock.calls.map((call) => [call[0], call[1].query])).toEqual([['/fsms/read/settings_get', {}], ['/fsms/read/access_list', {}]]);
  });

  it('writes one action as a POST with the body and the idempotency key it was given', async () => {
    mockPost.mockResolvedValue({ data: {}, meta: {} });
    await fsmsWrite('verify', { record_id: 5 }, { idempotencyKey: 'key-1' });
    expect(mockPost).toHaveBeenCalledWith('/fsms/write/verify', { record_id: 5 }, { signal: undefined, idempotencyKey: 'key-1' });
  });

  it('has one call for each online-only write', async () => {
    mockPost.mockResolvedValue({ data: {}, meta: {} });
    await submitRecord(5);
    await verifyRecord(5);
    await rejectRecord(5, 'Wrong unit');
    await reopenRecord(5, 'Missed a line');
    await deleteEntry(12, 'Entered twice');
    expect(mockPost.mock.calls.map((call) => [call[0], call[1]])).toEqual([
      ['/fsms/write/submit', { record_id: 5 }],
      ['/fsms/write/verify', { record_id: 5 }],
      ['/fsms/write/reject', { record_id: 5, reason: 'Wrong unit' }],
      ['/fsms/write/reopen', { record_id: 5, reason: 'Missed a line' }],
      ['/fsms/write/delete_entry', { entry_id: 12, reason: 'Entered twice' }],
    ]);
  });

  it('returns the answer as it came: the caller reads it with a schema', async () => {
    const answer = { data: { people: [] }, meta: { tz: 'Indian/Maldives' } };
    mockGet.mockResolvedValue(answer);
    expect(await fsmsRead('access_list', {})).toBe(answer);
  });
});

describe('a saved line is an outbox entry', () => {
  it('is kind entry.save: POST /fsms/write/save_entry with the body as it is', () => {
    const body = { form: 'temp_log', outlet_id: 2, unit_id: 7, date: '2026-11-22', data: { actual_temp: '4.5' } };
    expect(ENTRY_SAVE_KIND).toBe('entry.save');
    expect(saveEntryEntry(body)).toEqual({ module: 'fsms', kind: 'entry.save', method: 'POST', path: '/fsms/write/save_entry', body });
  });
});

describe('the parsed reads', () => {
  const signal = new AbortController().signal;

  it('reads the bootstrap', async () => {
    mockGet.mockResolvedValue({
      data: { me: { id: 1, name: 'Test Cook', is_admin: false, can_verify: false, forms: [], outlets: null }, outlets: OUTLETS, forms: FORMS, unit_types: {}, services: {}, today: '2026-11-22' },
      meta: {},
    });
    const { data } = await fsmsBootstrap({ signal });
    expect(mockGet).toHaveBeenCalledWith('/fsms/bootstrap', { signal });
    expect(data.outlets).toEqual(OUTLETS);
  });

  it('reads the board, a record, the day log and the sheet from the right actions', async () => {
    mockGet.mockResolvedValueOnce({ data: rawBoard(), meta: {} });
    expect((await fetchBoard(2, '2026-11-22', signal)).data.tiles).toHaveLength(1);
    expect(mockGet).toHaveBeenLastCalledWith('/fsms/read/board', { query: { outlet_id: 2, date: '2026-11-22' }, signal });

    mockGet.mockResolvedValueOnce({ data: rawRecordAnswer(), meta: {} });
    expect((await fetchRecord(501, signal)).data.record.id).toBe(501);
    expect(mockGet).toHaveBeenLastCalledWith('/fsms/read/record', { query: { record_id: 501 }, signal });

    mockGet.mockResolvedValueOnce({ data: { rows: [] }, meta: {} });
    expect((await fetchDayLog(2, '2026-11-22', signal)).data.rows).toEqual([]);
    expect(mockGet).toHaveBeenLastCalledWith('/fsms/read/day_log', { query: { outlet_id: 2, date: '2026-11-22' }, signal });

    mockGet.mockResolvedValueOnce({ data: { sheet: { title: 'x', outlet: 'y', month: 'November 2026', rows: [] } }, meta: {} });
    expect((await fetchSheet(2, 'temp_log:u7', '2026-11', signal)).data.title).toBe('x');
    expect(mockGet).toHaveBeenLastCalledWith('/fsms/read/sheet', { query: { outlet_id: 2, tile: 'temp_log:u7', month: '2026-11' }, signal });
  });

  it('refuses an answer it cannot read, with a sentence', async () => {
    mockGet.mockResolvedValue({ data: 'nope', meta: {} });
    await expect(fetchBoard(2, '2026-11-22', signal)).rejects.toThrow("We couldn't read that answer. Try again.");
    await expect(fetchRecord(1, signal)).rejects.toThrow("We couldn't read that answer");
    await expect(fsmsBootstrap({ signal })).rejects.toThrow("We couldn't read that answer");
    await expect(evaluateValues({ form: 'temp_log', outlet_id: 2, data: {} }, signal)).rejects.toThrow("We couldn't read that answer");
  });

  it('reads the verdict of evaluate', async () => {
    mockGet.mockResolvedValue({ data: { flag: 'deviation', messages: ['Too warm'], blocking: null }, meta: {} });
    expect(await evaluateValues({ form: 'temp_log', outlet_id: 2, data: { actual_temp: '9' } }, signal)).toEqual({ flag: 'deviation', messages: ['Too warm'], blocking: null });
  });
});
