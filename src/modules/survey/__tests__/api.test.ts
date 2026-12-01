import { ApiError, api, getAccessToken } from '@/lib/api';
import { downloadAndShare } from '@/lib/files';

import {
  EXPORT_MIME,
  addLink,
  createRound,
  deleteLink,
  exportFileName,
  fetchLink,
  fetchResults,
  fetchRound,
  fetchRounds,
  fetchSuggestions,
  isHasResponses,
  isRoundId,
  shareExport,
  updateLink,
  updateRound,
} from '../api';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() }, getAccessToken: jest.fn() };
});
jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), downloadAndShare: jest.fn() }));

const mocked = api as unknown as Record<'get' | 'post' | 'patch' | 'delete', jest.Mock>;
const download = downloadAndShare as jest.Mock;

const ROUND = { id: 2, title: 'Test round', status: 'open', responses_count: 14, links_count: 11, created_at: '2026-11-23T09:30:00+05:00' };
const LINK = { id: 11, name: 'Test Spa', url: 'https://portal.example.test/survey/abc', is_open: true, responses: 4 };

beforeEach(() => {
  for (const verb of Object.values(mocked)) verb.mockReset();
  download.mockReset();
});

describe('the rounds', () => {
  it('lists the rounds and checks the answer', async () => {
    mocked.get.mockResolvedValue({ data: [ROUND], meta: {} });
    const signal = new AbortController().signal;

    const result = await fetchRounds(signal);

    expect(mocked.get).toHaveBeenCalledWith('/surveys', { signal });
    expect(result.data).toEqual([ROUND]);
  });

  it('refuses a list that is not the contract', async () => {
    mocked.get.mockResolvedValue({ data: [{ title: 'No id' }], meta: {} });
    await expect(fetchRounds()).rejects.toThrow();
    mocked.get.mockResolvedValue({ data: null, meta: {} });
    await expect(fetchRounds()).rejects.toThrow();
  });

  it('starts a round with its title only', async () => {
    mocked.post.mockResolvedValue({ data: ROUND, meta: {} });

    await expect(createRound('Test round')).resolves.toEqual(ROUND);
    expect(mocked.post).toHaveBeenCalledWith('/surveys', { title: 'Test round' });
  });

  it('reads one round with its links, filter choices and languages', async () => {
    mocked.get.mockResolvedValue({
      data: { survey: { id: 2, title: 'Test round', status: 'open' }, links: [LINK], profile: [], languages: { en: 'English' } },
      meta: {},
    });

    const result = await fetchRound(2);

    expect(mocked.get).toHaveBeenCalledWith('/surveys/2', { signal: undefined });
    expect(result.data.links[0]).toEqual(LINK);
  });

  it('renames and closes with only the keys it was given', async () => {
    mocked.patch.mockResolvedValue({ data: { ...ROUND, status: 'closed' }, meta: {} });

    await expect(updateRound(2, { status: 'closed' })).resolves.toMatchObject({ status: 'closed' });
    expect(mocked.patch).toHaveBeenLastCalledWith('/surveys/2', { status: 'closed' });

    await updateRound('2', { title: 'New title' });
    expect(mocked.patch).toHaveBeenLastCalledWith('/surveys/2', { title: 'New title' });
  });
});

describe('the links', () => {
  it('adds a link with the department name the server asks for', async () => {
    mocked.post.mockResolvedValue({ data: LINK, meta: {} });

    await expect(addLink(2, 'Test Spa')).resolves.toEqual(LINK);
    expect(mocked.post).toHaveBeenCalledWith('/surveys/2/links', { department_name: 'Test Spa' });
  });

  it('reads one link', async () => {
    mocked.get.mockResolvedValue({ data: LINK, meta: {} });

    await expect(fetchLink(11)).resolves.toEqual(LINK);
    expect(mocked.get).toHaveBeenCalledWith('/surveys/links/11', { signal: undefined });
  });

  it('renames a link and opens or closes it', async () => {
    mocked.patch.mockResolvedValue({ data: { ...LINK, is_open: false }, meta: {} });

    await expect(updateLink(11, { is_open: false })).resolves.toMatchObject({ is_open: false });
    expect(mocked.patch).toHaveBeenLastCalledWith('/surveys/links/11', { is_open: false });

    await updateLink(11, { department_name: 'Test Spa 2' });
    expect(mocked.patch).toHaveBeenLastCalledWith('/surveys/links/11', { department_name: 'Test Spa 2' });
  });

  it('deletes a link by id', async () => {
    mocked.delete.mockResolvedValue({ data: null, meta: {} });

    await deleteLink(11);
    expect(mocked.delete).toHaveBeenCalledWith('/surveys/links/11');
  });
});

describe('the results and the suggestions', () => {
  it('sends the five filters as query parameters, and nothing else', async () => {
    mocked.get.mockResolvedValue({ data: { total: 0, links: [], sections: [], questions: [] }, meta: {} });

    await fetchResults(2, { link: '11', gender: 'female', level: 'b', tenure: '1-3', language: 'dv' });

    expect(mocked.get).toHaveBeenCalledWith('/surveys/2/results', {
      query: { link: '11', gender: 'female', level: 'b', tenure: '1-3', language: 'dv' },
      signal: undefined,
    });
  });

  it('leaves out a filter that holds nothing and one it does not know', async () => {
    mocked.get.mockResolvedValue({ data: { total: 0, links: [], sections: [], questions: [] }, meta: {} });

    await fetchResults(2, { gender: 'female', level: '', ...({ page: '2' } as object) });

    expect(mocked.get).toHaveBeenCalledWith('/surveys/2/results', { query: { gender: 'female' }, signal: undefined });
  });

  it('asks for no filters at all by default', async () => {
    mocked.get.mockResolvedValue({ data: { total: 0, links: [], sections: [], questions: [] }, meta: {} });

    await fetchResults(2);
    expect(mocked.get).toHaveBeenCalledWith('/surveys/2/results', { query: {}, signal: undefined });
  });

  it('reads the rows of the suggestions with the same filters', async () => {
    mocked.get.mockResolvedValue({
      data: { rows: [{ department: 'Test Spa', language: 'en', question_key: 'q1', question: 'Q', text: 'More hot water.' }] },
      meta: {},
    });

    const result = await fetchSuggestions(2, { language: 'en' });

    expect(mocked.get).toHaveBeenCalledWith('/surveys/2/suggestions', { query: { language: 'en' }, signal: undefined });
    expect(result.data).toHaveLength(1);
    expect(result.data[0].text).toBe('More hot water.');
  });
});

describe('the export', () => {
  it('downloads the Excel file from the portal with the access token, and nothing else of the client', async () => {
    download.mockResolvedValue({ shared: true, fileName: 'survey-2-responses.xlsx' });

    await shareExport(2);

    expect(download).toHaveBeenCalledTimes(1);
    const options = download.mock.calls[0][0];
    // A path that starts with "/" is taken relative to the API base, so the bearer can only go to the portal's own export route.
    expect(options.url).toBe('/surveys/2/export');
    expect(options.fileName).toBe('survey-2-responses.xlsx');
    expect(options.mime).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(options.getToken).toBe(getAccessToken);
    expect(options).not.toHaveProperty('headers');
  });

  it('passes a cancel signal on', async () => {
    download.mockResolvedValue({ shared: true, fileName: 'x.xlsx' });
    const controller = new AbortController();

    await shareExport(2, { signal: controller.signal });

    expect(download.mock.calls[0][0].signal).toBe(controller.signal);
  });

  it('names the file and the type as the server does', () => {
    expect(exportFileName(7)).toBe('survey-7-responses.xlsx');
    expect(EXPORT_MIME).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
});

describe('reading an error', () => {
  const conflict = (reason: string | null, status = 409) =>
    new ApiError({ status, code: 'conflict', message: 'x', reason });

  it('knows the delete of a link that already has answers', () => {
    expect(isHasResponses(conflict('has_responses'))).toBe(true);
    expect(isHasResponses(conflict('other'))).toBe(false);
    expect(isHasResponses(conflict(null))).toBe(false);
    expect(isHasResponses(conflict('has_responses', 422))).toBe(false);
    expect(isHasResponses(new Error('boom'))).toBe(false);
    expect(isHasResponses(null)).toBe(false);
  });

  it('accepts a round id only when it is a whole number above zero', () => {
    expect(isRoundId('12')).toBe(true);
    expect(isRoundId(12)).toBe(true);
    expect(isRoundId('0')).toBe(false);
    expect(isRoundId('012')).toBe(false);
    expect(isRoundId('abc')).toBe(false);
    expect(isRoundId('12/results')).toBe(false);
    expect(isRoundId('')).toBe(false);
    expect(isRoundId(undefined)).toBe(false);
  });
});
