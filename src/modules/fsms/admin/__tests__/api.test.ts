/**
 * The calls of the admin side: the three reads, the two writes (with their Idempotency-Key and the server's sentence when it
 * refuses), the staff search of the picker, and the wiring of the CSV export (acceptance 1 and 5: the URL and the file name).
 */
import { ApiError, api } from '@/lib/api';
import { serializeQuery } from '@/lib/api/query';

import { BASE } from '../../api';
import { FORMS, META, OUTLETS } from '../../board/testing/fixtures';
import {
  CSV_MIME,
  EXPORT_PATH,
  STAFF_SEARCH_PATH,
  exportFileName,
  exportQuery,
  exportUrlFor,
  fetchAccess,
  fetchReport,
  fetchSettings,
  saveAccess,
  saveSettings,
  staffSearch,
} from '../api';
import { PEOPLE, rawReport, rawSettings } from '../testing/fixtures';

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

describe('the reads', () => {
  it('asks for the report of one outlet and month', async () => {
    mockGet.mockResolvedValue({ data: { report: rawReport() }, meta: META });
    const result = await fetchReport(2, '2026-11');
    expect(mockGet).toHaveBeenCalledWith(`${BASE}/read/report`, expect.objectContaining({ query: { outlet_id: 2, month: '2026-11' } }));
    expect(result.data.month).toBe('November 2026');
  });

  it('asks for the settings and the access list with no input', async () => {
    mockGet.mockResolvedValueOnce({ data: rawSettings(), meta: META });
    const settings = await fetchSettings();
    expect(mockGet).toHaveBeenCalledWith(`${BASE}/read/settings_get`, expect.objectContaining({ query: {} }));
    expect(settings.data.outlets).toHaveLength(2);

    mockGet.mockResolvedValueOnce({ data: { people: PEOPLE }, meta: META });
    const access = await fetchAccess();
    expect(mockGet).toHaveBeenCalledWith(`${BASE}/read/access_list`, expect.objectContaining({ query: {} }));
    expect(access.data).toHaveLength(4);
  });

  it('hands the signal of a query that leaves the screen to the API client', async () => {
    mockGet.mockResolvedValue({ data: rawSettings(), meta: META });
    const controller = new AbortController();
    await fetchSettings(controller.signal);
    expect(mockGet.mock.calls[0][1].signal).toBe(controller.signal);
  });

  it('says when an answer cannot be read', async () => {
    mockGet.mockResolvedValue({ data: { something: 'else' }, meta: META });
    await expect(fetchReport(2, '2026-11')).rejects.toThrow("We couldn't read that answer. Try again.");
    await expect(fetchSettings()).rejects.toThrow("We couldn't read that answer. Try again.");
    await expect(fetchAccess()).rejects.toThrow("We couldn't read that answer. Try again.");
  });
});

describe('the writes', () => {
  it('post the section to settings_save with an Idempotency-Key, and answer with the settings the server sends back', async () => {
    mockPost.mockResolvedValue({ data: rawSettings(), meta: META });
    const settings = await saveSettings({ section: 'limits', limits: { chiller: { target: 3, op_limit: 8 } } }, { idempotencyKey: 'test-key-1' });

    expect(mockPost).toHaveBeenCalledWith(
      `${BASE}/write/settings_save`,
      { section: 'limits', limits: { chiller: { target: 3, op_limit: 8 } } },
      { signal: undefined, idempotencyKey: 'test-key-1' },
    );
    expect(settings.outlets).toHaveLength(2);
  });

  it('post one person to access_save and answer with the people', async () => {
    mockPost.mockResolvedValue({ data: { people: PEOPLE }, meta: META });
    const people = await saveAccess({ user_id: 7003, fsms_role: 'user', can_verify: true, forms: ['cooking'], outlets: [2] }, { idempotencyKey: 'test-key-2' });

    expect(mockPost).toHaveBeenCalledWith(
      `${BASE}/write/access_save`,
      { user_id: 7003, fsms_role: 'user', can_verify: true, forms: ['cooking'], outlets: [2] },
      { signal: undefined, idempotencyKey: 'test-key-2' },
    );
    expect(people).toHaveLength(4);
  });

  it('let the server refuse with its own sentence', async () => {
    mockPost.mockRejectedValue(new ApiError({ status: 422, code: 'validation_failed', message: 'This person does not have FSMS access in the portal' }));
    await expect(saveAccess({ user_id: 7010, fsms_role: 'user', can_verify: false, forms: [], outlets: [] })).rejects.toMatchObject({
      status: 422,
      message: 'This person does not have FSMS access in the portal',
    });

    mockPost.mockRejectedValue(new ApiError({ status: 422, code: 'validation_failed', message: 'chiller / target must be a number' }));
    const settings = saveSettings({ section: 'limits', limits: {} });
    await expect(settings).rejects.toMatchObject({ status: 422, message: 'chiller / target must be a number' });
  });

  it('say when the answer of a save cannot be read', async () => {
    mockPost.mockResolvedValue({ data: [], meta: META });
    await expect(saveSettings({ section: 'limits', limits: {} })).rejects.toThrow("We couldn't read that answer. Try again.");
  });
});

describe('the CSV export', () => {
  it('goes to /fsms/export with the outlet, the month and the record form', () => {
    expect(EXPORT_PATH).toBe('/fsms/export');
    expect(serializeQuery(exportQuery(2, '2026-11', 'temp_log'))).toBe('outlet_id=2&month=2026-11&form=temp_log');
    expect(exportUrlFor(2, '2026-11', 'temp_log')).toBe('/fsms/export?outlet_id=2&month=2026-11&form=temp_log');
  });

  it('is a CSV file', () => {
    expect(CSV_MIME).toBe('text/csv');
  });

  it("is named as the server names it: the record form, the outlet and the month", () => {
    expect(exportFileName('temp_log', 'Test Kitchen', '2026-11')).toBe('fsms_temp_log_Test-Kitchen_2026-11.csv');
    // The website turns every run of characters that are not a letter or a digit into one dash, keeping the case.
    expect(exportFileName('cooking', 'Main  Kitchen / Grill', '2026-01')).toBe('fsms_cooking_Main-Kitchen-Grill_2026-01.csv');
    expect(exportFileName('thawing', '', '2026-11')).toBe('fsms_thawing__2026-11.csv');
  });

  it('uses the outlet the report shows, as the server listed it', () => {
    expect(exportFileName('temp_log', OUTLETS[1].name, '2026-11')).toBe(`fsms_temp_log_${OUTLETS[1].name.replace(/[^a-z0-9]+/gi, '-')}_2026-11.csv`);
    expect(FORMS.temp_log.type).toBe('temp_log');
  });
});

describe('the staff search of the access picker', () => {
  it("is the events module's staff search, by name or staff ID", async () => {
    mockGet.mockResolvedValue({ data: [{ id: 7010, staff_id: 'TEST0010', name: 'Test Gardener', department: 'Test Grounds', position: 'Test gardener' }] });
    const people = await staffSearch(' gardener ', new AbortController().signal);
    expect(mockGet).toHaveBeenCalledWith(STAFF_SEARCH_PATH, expect.objectContaining({ query: { q: 'gardener', limit: 20 } }));
    expect(people).toStrictEqual([{ id: 7010, staff_id: 'TEST0010', name: 'Test Gardener', department: 'Test Grounds', position: 'Test gardener', avatar_url: null }]);
  });

  it('leaves out a person the answer gives no staff ID', async () => {
    mockGet.mockResolvedValue({ data: [{ id: 1, name: 'No staff ID' }, { id: null, staff_id: 'TEST0011', name: 'Test Visitor' }] });
    expect(await staffSearch('', new AbortController().signal)).toStrictEqual([
      { id: null, staff_id: 'TEST0011', name: 'Test Visitor', department: null, position: null, avatar_url: null },
    ]);
  });
});
